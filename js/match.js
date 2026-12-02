/* ============================================================
   Matching automático do minimapa — v2 (rápido e tolerante a névoa)

   Como decide (ideia do palace-finder / shinumino, adaptada ao JS):
   - O minimapa é um quadrado da arte do mapa (sem rotação). A captura é
     redimensionada para COMPARE×COMPARE e comparada com os mapas.
   - NCC MASCARADO: só entram os pixels claros dos DOIS lados — a névoa
     (fundo escuro) e a UI preta são ignoradas. Tela que não é mapa
     (mundo do jogo) não correlaciona → score baixo.
   - Fontes de imagem em cadeia: local → proxy weserv (1024px, leve) →
     espelho wsrv → direto. Tudo que carrega fica no Cache Storage —
     depois da1ª vez, detecção é instantânea.
   - preload() carrega os32 mapas em segundo plano (3 em paralelo) e
     reporta progresso — o usuário não espera na hora de detectar.

   Posição do jogador:
   - A seta do jogador no minimapa é VERMELHA (legenda do jogo):
     "현재 위치(미니맵)" = seta vermelha. trackPlayer acha o blob vermelho
     (ou, na falta, o ponto mais brilhante), preferindo a vizinhança da
     última posição — trava no marcador e não salta para outros ícones.
   ============================================================ */
(function () {
  "use strict";

  const COMPARE = 128;          // lado da comparação (px)
  const SCORE_MIN = 0.55;       // NCC mínimo para aceitar (com confirmação2x no loop)
  const MARGIN = 0.035;         // margem sobre o2º colocado DIFERENTE
  const MASK_MIN = 300;         // mín. de pixels claros em comum p/ NCC valer

  // cache em memória: key → {g: Float32Array(128*128) cinza cru}
  const mapCache = new Map();
  const loading = new Map();    // key → Promise (evita carregar2x)
  const preloadState = { running: false };

  function bare(url) { return String(url).replace(/^https?:\/\//, ""); }

  /* fontes em ordem: local (se existir), proxy CORS leve, espelho, direto */
  function mapSrc(s) {
    const b = bare(s.url);
    return [
      "maps/" + s.map,
      "https://images.weserv.nl/?url=" + b + "&w=1024",
      "https://wsrv.nl/?url=" + b + "&w=1024",
      s.url
    ];
  }

  function loadImage(src, cors) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (cors !== false) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Falha ao carregar " + src));
      img.src = src;
    });
  }

  async function blobToImage(blob) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(blob); } catch (e) {}
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("decode")); };
      img.src = url;
    });
  }

  /* carrega a imagem: Cache Storage → fetch (guarda no cache) → <img> */
  async function loadAny(src) {
    try {
      if (window.caches) {
        const c = await caches.open("aniimo-maps-v1");
        const hit = await c.match(src);
        if (hit) {
          const blob = await hit.blob();
          if (blob.size > 1000) return await blobToImage(blob);
        }
      }
    } catch (e) {}
    try {
      const res = await fetch(src, { mode: "cors" });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 1000) {
          try {
            if (window.caches) {
              const c = await caches.open("aniimo-maps-v1");
              await c.put(src, res.clone());
            }
          } catch (e) {}
          return await blobToImage(blob);
        }
      }
    } catch (e) {}
    return await loadImage(src); // pode ficar "tainted" → detectado no getImageData
  }

  /* redimensiona para size×size (centro, quadrado) e devolve cinza cru Float32 */
  function grayFrom(img, size) {
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    const rgba = ctx.getImageData(0, 0, size, size).data; // lança se tainted
    const g = new Float32Array(size * size);
    for (let i = 0; i < g.length; i++) {
      g[i] = (rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 3;
    }
    return g;
  }

  /* ImageData da tela → cinza cru Float32 em size×size */
  function regionGray(imgd, size) {
    const w = imgd.width, h = imgd.height;
    const tmp = document.createElement("canvas");
    tmp.width = w; tmp.height = h;
    tmp.getContext("2d").putImageData(imgd, 0, 0);
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(tmp, 0, 0, w, h, 0, 0, size, size);
    const rgba = ctx.getImageData(0, 0, size, size).data;
    const g = new Float32Array(size * size);
    for (let i = 0; i < g.length; i++) {
      g[i] = (rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 3;
    }
    return g;
  }

  /* ---------- NCC mascarado: só pixels claros nos DOIS lados ----------
     Névoa/fundo escuro (v<=28) é ignorada dos dois lados — tela parcialmente
     explorada e UI preta não contaminam. Poucos pixels em comum → -1. */
  function nccMasked(a, b) {
    const n = Math.min(a.length, b.length);
    let sa = 0, sb = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
      const av = a[i], bv = b[i];
      if (av > 28 && bv > 28) { sa += av; sb += bv; cnt++; }
    }
    if (cnt < MASK_MIN) return -1;
    const ma = sa / cnt, mb = sb / cnt;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) {
      const av = a[i], bv = b[i];
      if (av > 28 && bv > 28) {
        const x = av - ma, y = bv - mb;
        num += x * y; da += x * x; db += y * y;
      }
    }
    if (da <= 0 || db <= 0) return -1;
    return num / Math.sqrt(da * db);
  }

  async function getMapData(s) {
    const srcs = mapSrc(s);
    const key = srcs[0];
    if (mapCache.has(key)) return mapCache.get(key);
    if (loading.has(key)) return loading.get(key);
    const p = (async () => {
      let lastErr;
      for (const src of srcs) {
        try {
          const img = await loadAny(src);
          const g = grayFrom(img, COMPARE); // lança se canvas tainted
          const entry = { g };
          mapCache.set(key, entry);
          return entry;
        } catch (e) { lastErr = e; }
      }
      throw lastErr || new Error("mapa indisponível");
    })().finally(() => loading.delete(key));
    loading.set(key, p);
    return p;
  }

  function countReady(sanctums) {
    let ready = 0;
    for (const s of sanctums) if (mapCache.has(mapSrc(s)[0])) ready++;
    return ready;
  }

  /* carrega os mapas em segundo plano (3 em paralelo), reporta progresso */
  function preload(sanctums, onProgress) {
    if (preloadState.running || !sanctums || !sanctums.length) {
      if (onProgress) { try { onProgress({ ready: countReady(sanctums || []), total: (sanctums || []).length }); } catch (e) {} }
      return;
    }
    preloadState.running = true;
    const queue = sanctums.slice();
    const total = queue.length;
    const report = () => {
      if (!onProgress) return;
      try { onProgress({ ready: countReady(sanctums), total }); } catch (e) {}
    };
    report();
    const next = async () => {
      const s = queue.shift();
      if (!s) return;
      try { await getMapData(s); } catch (e) {}
      report();
      await next();
    };
    Promise.all([next(), next(), next()]).then(() => {
      preloadState.running = false;
      report();
    });
  }

  /* ---------- slots de busca do minimapa ----------
     HUD costuma ficar nos cantos (tamanhos pequenos) e a tela do mapa (M)
     ocupa o centro (tamanhos grandes). Cobre os dois casos. */
  function pickSlots(W, H) {
    const min = Math.min(W, H);
    const slots = [];
    const add = (frac, pts) => {
      let side = Math.round(min * frac);
      if (side > min) side = min;
      if (side < 24) return;
      for (let k = 0; k < pts.length; k++) {
        const cx = Math.round(pts[k][0] * W);
        const cy = Math.round(pts[k][1] * H);
        let sx = Math.round(cx - side / 2);
        let sy = Math.round(cy - side / 2);
        sx = Math.max(0, Math.min(W - side, sx));
        sy = Math.max(0, Math.min(H - side, sy));
        slots.push({ sx, sy, sw: side, sh: side });
      }
    };
    const P12 = [
      [0.10, 0.10], [0.50, 0.08], [0.90, 0.10],
      [0.08, 0.50], [0.92, 0.50],
      [0.10, 0.90], [0.50, 0.92], [0.90, 0.90],
      [0.26, 0.26], [0.74, 0.26], [0.26, 0.74], [0.74, 0.74]
    ];
    const P5 = [[0.50, 0.50], [0.30, 0.50], [0.70, 0.50], [0.50, 0.30], [0.50, 0.70]];
    add(0.13, P12);
    add(0.20, P12);
    add(0.34, P5);
    add(0.55, P5);
    add(0.78, [[0.5, 0.5]]);
    return slots;
  }

  /* ---------- detecção AUTOMÁTICA ----------
     Varre os slots, compara com os mapas já carregados e devolve o melhor.
     Nunca lança: sempre traz {id, score, confident, rect, ready, total}. */
  async function detectMinimap(frameCanvas, sanctums) {
    const total = sanctums ? sanctums.length : 0;
    const ready = sanctums ? countReady(sanctums) : 0;
    const base = { id: null, score: 0, secondScore: 0, confident: false, rect: null, ready, total };
    try {
      if (!frameCanvas || !frameCanvas.width || !frameCanvas.height) return base;
      const ctx = frameCanvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return base;
      const W = frameCanvas.width, H = frameCanvas.height;

      const maps = [];
      if (sanctums) {
        for (const s of sanctums) {
          const e = mapCache.get(mapSrc(s)[0]);
          if (e) maps.push({ id: s.id, g: e.g });
        }
      }
      if (!maps.length) return base; // nada carregado ainda → progresso só

      const slots = pickSlots(W, H);
      const rbest = [];
      for (let k = 0; k < slots.length; k++) {
        const sl = slots[k];
        if (sl.sx < 0 || sl.sy < 0 || sl.sx + sl.sw > W || sl.sy + sl.sh > H) continue;
        let imgd;
        try { imgd = ctx.getImageData(sl.sx, sl.sy, sl.sw, sl.sh); } catch (e) { continue; }
        const region = regionGray(imgd, COMPARE);
        // rejeita região escura (névoa/UI preta) — barato e corta muito lixo
        let m = 0;
        for (let i = 0; i < region.length; i++) m += region[i];
        if (m / region.length < 18) continue;

        let b = null;
        for (let j = 0; j < maps.length; j++) {
          const score = nccMasked(region, maps[j].g);
          if (!b || score > b.score) b = { id: maps[j].id, score, sl };
        }
        if (b) rbest.push(b);
      }
      if (!rbest.length) return base;

      rbest.sort((a, b) => b.score - a.score);
      const best = rbest[0];
      let second = null;
      for (let k = 1; k < rbest.length; k++) {
        if (rbest[k].id !== best.id) { second = rbest[k]; break; }
      }
      const confident = best.score >= SCORE_MIN &&
        (!second || (best.score - second.score) >= MARGIN);
      return {
        id: best.id,
        score: best.score,
        secondScore: second ? second.score : 0,
        confident,
        rect: {
          x: best.sl.sx / W, y: best.sl.sy / H,
          w: best.sl.sw / W, h: best.sl.sh / H
        },
        ready, total
      };
    } catch (e) {
      return base;
    }
  }

  /* ---------- posição do jogador (puro, testável sem canvas) ----------
     1) acha pixels VERMELHOS (a seta do jogador é vermelha);
     2) senão, pontos bem brilhantes;
     3) com última posição: janela ao redor dela (não salta p/ outros ícones);
       sem última: célula mais densa (8×8);
     4) centroide do conjunto → {x, y} em % + n (nº de pixels). */
  function trackPlayerCore(data, W, H, prev) {
    if (!data || !W || !H) return null;
    const rx = [], ry = [];
    const bx = [], by = [];
    let sum = 0, cnt = 0, max = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const v = (r + g + b) / 3;
        sum += v; cnt++;
        if (v > max) max = v;
        if (r > 110 && (r - g) > 55 && (r - b) > 40) { rx.push(x); ry.push(y); }
      }
    }
    if (!cnt) return null;
    const avg = sum / cnt;

    let xs, ys;
    if (rx.length >= 4) {
      xs = rx; ys = ry;
    } else {
      const thr = Math.max(avg + 60, max * 0.78);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
          if (v >= thr) { bx.push(x); by.push(y); }
        }
      }
      if (bx.length < 3) return null;
      xs = bx; ys = by;
    }

    if (prev) {
      // janela ao redor da última posição
      const px = (prev.x / 100) * W, py = (prev.y / 100) * H;
      const R = Math.max(14, 0.30 * Math.min(W, H));
      const R2 = R * R;
      const wx = [], wy = [];
      for (let k = 0; k < xs.length; k++) {
        const dx = xs[k] - px, dy = ys[k] - py;
        if (dx * dx + dy * dy <= R2) { wx.push(xs[k]); wy.push(ys[k]); }
      }
      if (wx.length >= 4) { xs = wx; ys = wy; }
      else if (xs.length > 80) return null; // muitos vermelhos longe → dúvida, mantém a última
    } else if (xs.length > 60) {
      // sem histórico: pega a célula mais densa (8×8) e vizinhança
      const G = 8;
      const cells = new Array(G * G).fill(0);
      const cellOf = k => {
        const cx = Math.min(G - 1, Math.floor((xs[k] / W) * G));
        const cy = Math.min(G - 1, Math.floor((ys[k] / H) * G));
        return cy * G + cx;
      };
      for (let k = 0; k < xs.length; k++) cells[cellOf(k)]++;
      let bi = 0;
      for (let k = 1; k < cells.length; k++) if (cells[k] > cells[bi]) bi = k;
      const gx = bi % G, gy = Math.floor(bi / G);
      const wx = [], wy = [];
      for (let k = 0; k < xs.length; k++) {
        const cx = Math.min(G - 1, Math.floor((xs[k] / W) * G));
        const cy = Math.min(G - 1, Math.floor((ys[k] / H) * G));
        if (Math.abs(cx - gx) <= 1 && Math.abs(cy - gy) <= 1) { wx.push(xs[k]); wy.push(ys[k]); }
      }
      if (wx.length >= 3) { xs = wx; ys = wy; }
    }

    if (xs.length < 3) return null;
    let sx = 0, sy = 0;
    for (let k = 0; k < xs.length; k++) { sx += xs[k]; sy += ys[k]; }
    return { x: (sx / xs.length / W) * 100, y: (sy / xs.length / H) * 100, n: xs.length };
  }

  /* versão canvas (o loop de detecção chama esta) */
  function trackPlayer(minimapCanvas, prev) {
    try {
      const ctx = minimapCanvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      const W = minimapCanvas.width, H = minimapCanvas.height;
      if (!W || !H) return null;
      const data = ctx.getImageData(0, 0, W, H).data;
      return trackPlayerCore(data, W, H, prev);
    } catch (e) {
      return null;
    }
  }

  /* identificação por captura (fluxo legado, mantido por compatibilidade) */
  async function identify(captureDataUrl, sanctums) {
    const capImg = await loadImage(captureDataUrl);
    const capData = grayFrom(capImg, COMPARE);
    const results = [];
    for (const s of sanctums) {
      try {
        const m = await getMapData(s);
        results.push({ id: s.id, score: nccMasked(capData, m.g), url: s.url });
      } catch (e) {
        results.push({ id: s.id, score: -1, url: s.url });
      }
    }
    results.sort((a, b) => b.score - a.score);
    const best = results[0];
    const second = results[1];
    const confident = best.score > 0 &&
      (second ? (best.score - second.score >= 0.06) : true);
    const shortlist = results
      .filter(r => r.score >= best.score - 0.22)
      .slice(0, 4)
      .map(r => r.id);
    return { best, shortlist, confident };
  }

  window.ANIIMO_MATCH = {
    identify, detectMinimap, trackPlayer, preload,
    loadImage, getMapData,
    // funções puras p/ testes
    _test: { nccMasked, trackPlayerCore, pickSlots, mapSrc, grayFrom }
  };
})();
