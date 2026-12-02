/* ============================================================
   Matching automático de minimapa — identifica qual sanctum
   você está, comparando a captura com os 32 mapas.

   Mecânica (ideia do palace-finder / Shinumino, em JS):
   - A captura do minimapa é uma parte da arte do mapa, apenas
     scalada. O minimapa não gira.
   - Para cada mapa, redimensiona-se a captura e o mapa para um
     tamanho de comparação fixo e calcula a correlação normalizada
     (NCC) em tons de cinza. O mapa com a maior correlação é o
     melhor candidato.
   - Retorna o melhor sanctum + confiança, e uma lista curta de
     alternativas próximas (caso a captura seja pouca explorada).
   ============================================================ */
(function () {
  "use strict";

  const COMPARE = 128;          // tamanho de comparação (px) para NCC
  const CONFIDENT = 0.06;       // margem mínima sobre o 2º lugar = confiante
  const SHORTLIST_GAP = 0.22;   // maps dentro disso do melhor = "pode ser"

  // cache de canvases dos mapas (por url) -> {img, data, nccBase}
  const mapCache = new Map();

  // Resolve a fonte de um mapa de referência. PREFERÊ imagens locais em
  // maps/ (mesma origem → sem CORS, rápido, confiável). Depois usa um proxy
  // CORS de imagem (weserv) que serve a imagem com cabeçalhos permitidos —
  // sem isso o canvas fica "tainted" e o getImageData falha (matching quebrado).
  // Só usa o aniimo.kr remoto direto por último (provavelmente sem CORS).
  function mapSrc(s) {
    const local = "maps/" + s.map; // ex: maps/sanctum_32.webp
    const proxy = "https://images.weserv.nl/?url=" + s.url.replace(/^https?:\/\//, "");
    return [local, proxy, s.url];   // tentativas em ordem
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Falha ao carregar " + src));
      img.src = src;
    });
  }

  function toGrayCanvas(img, size) {
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    // preserva proporção: corta centro para manter quadrado
    const s = Math.min(img.width, img.height);
    const sx = (img.width - s) / 2, sy = (img.height - s) / 2;
    ctx.drawImage(img, sx, sy, s, s, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
  }

  function ncc(a, b, n) {
    // a e b: arrays RGBA; converte para cinza, calcula NCC
    let sa = 0, sb = 0;
    const n2 = n * n;
    const ga = new Float32Array(n2), gb = new Float32Array(n2);
    for (let i = 0; i < n2; i++) {
      const av = (a[i * 4] + a[i * 4 + 1] + a[i * 4 + 2]) / 3;
      const bv = (b[i * 4] + b[i * 4 + 1] + b[i * 4 + 2]) / 3;
      ga[i] = av; gb[i] = bv;
      sa += av; sb += bv;
    }
    sa /= n2; sb /= n2;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n2; i++) {
      const x = ga[i] - sa, y = gb[i] - sb;
      num += x * y; da += x * x; db += y * y;
    }
    if (da === 0 || db === 0) return -1;
    return num / Math.sqrt(da * db);
  }

  async function getMapData(s) {
    // sanctum (objeto) → tentativas de fonte: local primeiro, remoto depois
    const srcs = Array.isArray(s) ? s : mapSrc(s);
    // cache por primeira fonte bem-sucedida
    const key = (Array.isArray(s) ? s[0] : mapSrc(s)[0]);
    if (mapCache.has(key)) return mapCache.get(key);

    let lastErr;
    for (const src of srcs) {
      try {
        const img = await loadImage(src);
        const data = toGrayCanvas(img, COMPARE);
        const entry = { data, w: img.width, h: img.height, src };
        mapCache.set(key, entry);
        return entry;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("Não foi carregar o mapa de referência");
  }

  /**
   * Compara a captura (dataURL) com os sanctums e retorna o melhor.
   * Retorna: { best: {id, score}, shortlist: [ids], confident: bool }
   */
  async function identify(captureDataUrl, sanctums) {
    const capImg = await loadImage(captureDataUrl);
    const capData = toGrayCanvas(capImg, COMPARE);

    const results = [];
    for (const s of sanctums) {
      try {
        const m = await getMapData(s);
        const score = ncc(capData, m.data, COMPARE);
        results.push({ id: s.id, score, url: s.url });
      } catch (e) {
        results.push({ id: s.id, score: -1, url: s.url });
      }
    }
    results.sort((a, b) => b.score - a.score);

    const best = results[0];
    const second = results[1];
    const confident = best.score > 0 &&
      (second ? (best.score - second.score >= CONFIDENT) : true);
    const shortlist = results
      .filter(r => r.score >= best.score - SHORTLIST_GAP)
      .slice(0, 4)
      .map(r => r.id);

    return { best, shortlist, confident };
  }

  /* converte ImageData (region) para cinza em tamanho COMPARE */
  function regionToGray(data, w, h, size) {
    const tmp = document.createElement("canvas");
    tmp.width = w; tmp.height = h;
    tmp.getContext("2d").putImageData(new ImageData(data, w, h), 0, 0);
    return toGrayCanvas(tmp, size);
  }

  /* ---------- detecção AUTOMÁTICA do minimapa na tela compartilhada ----------
     Percorre a tela em grade e, para cada região candidata, compara com os
     32 mapas (NCC). Retorna o sanctum encontrado e o retângulo (em fração da
     tela) onde o minimapa está. Así o app acha o minimapa sozinho, sem o
     usuário arrastar caixa nem confirmar — igual ao MOANIIMO. */
  async function detectMinimap(frameCanvas, sanctums) {
    const ctx = frameCanvas.getContext("2d", { willReadFrequently: true });
    const W = frameCanvas.width, H = frameCanvas.height;
    if (!W || !H) return null;
    const grid = 5;                 // 5x5 posições de busca
    const sizes = [0.12, 0.20];     // frações da tela para o lado do minimapa

    // guarda todos os candidatos (região -> melhor sanctum) para conferência
    const candidates = [];

    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        for (const frac of sizes) {
          const cw = Math.round(Math.min(W, H) * frac);
          const ch = cw;                               // minimapa quadrado
          const cx = ((gx + 0.5) / grid) * W;
          const cy = ((gy + 0.5) / grid) * H;
          const sx = Math.max(0, Math.round(cx - cw / 2));
          const sy = Math.max(0, Math.round(cy - ch / 2));
          const sw = Math.min(cw, W - sx);
          const sh = Math.min(ch, H - sy);
          if (sw < 24 || sh < 24) continue;

          const regionData = ctx.getImageData(sx, sy, sw, sh).data;
          const capData = regionToGray(regionData, sw, sh, COMPARE);

          // melhor sanctum para esta região
          let bestHere = null;
          for (const s of sanctums) {
            try {
              const m = await getMapData(s);
              const score = ncc(capData, m.data, COMPARE);
              if (!bestHere || score > bestHere.score) {
                bestHere = { id: s.id, score };
              }
            } catch (e) { /* mapa de referência não carregou */ }
          }
          if (bestHere) {
            candidates.push({
              id: bestHere.id, score: bestHere.score, sx, sy, sw, sh
            });
          }
        }
      }
    }
    if (!candidates.length) return null;

    // ordena por score. Aceita só se score alto E com margem sobre o
    // segundo melhor — evita falsos positivos (NCC de imagens sem
    // relação raramente passa de ~0.6; mapa real dá 0.7+).
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const second = candidates[1];
    const SCORE_MIN = 0.70;
    const MARGIN = 0.05;
    const confident = best.score >= SCORE_MIN &&
      (second ? (best.score - second.score >= MARGIN) : true);
    if (!confident) return null;

    return {
      id: best.id,
      score: best.score,
      confident,
      rect: {
        x: best.sx / W, y: best.sy / H,
        w: best.sw / W, h: best.sh / H
      }
    };
  }

  /* Detecta a posição do jogador dentro do minimapa.
     O marcador do jogador é normalmente um ponto brilhante e distinto do
     fundo do mapa. Retorna {x, y} em % do minimapa, ou null se não achar. */
  function trackPlayer(minimapCanvas) {
    const ctx = minimapCanvas.getContext("2d", { willReadFrequently: true });
    const W = minimapCanvas.width, H = minimapCanvas.height;
    if (!W || !H) return null;
    const data = ctx.getImageData(0, 0, W, H).data;

    let max = 0, sum = 0, n = 0;
    for (let i = 0; i < W * H; i++) {
      const v = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
      if (v > max) max = v;
      sum += v; n++;
    }
    const avg = sum / n;
    const thr = Math.max(avg + 55, max * 0.75);

    let sx = 0, sy = 0, cnt = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
        if (v >= thr) { sx += x; sy += y; cnt++; }
      }
    }
    if (cnt < 3) return null;
    return { x: (sx / cnt / W) * 100, y: (sy / cnt / H) * 100 };
  }

  window.ANIIMO_MATCH = {
    identify, detectMinimap, trackPlayer, loadImage, getMapData
  };
})();
