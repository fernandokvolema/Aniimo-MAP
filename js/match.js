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

  window.ANIIMO_MATCH = { identify, loadImage, getMapData };
})();
