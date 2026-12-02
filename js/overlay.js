/* ============================================================
   OverlayStage — motor do overlay de mapa do Roubo dos Ovos.

   Recursos:
   - Mapa sobreposto, opacidade/zoom/rotação ajustáveis
   - Modo grande (tela cheia) ou pequeno (canto)
   - Camada de ícones (baús, ovos, chaves, portas, desafios, bosses) com toggle
   - Calibração: toque no mapa para posicionar ícones (salvo por Santuário)
   - Leitura de localização: captura de tela + box do minimapa + seleção do
     Santuário (mesma ideia do palace-finder: reconhece qual mapa você está)
   - Arrasto, redimensionamento, Atalhos de teclado, Document PiP
   ============================================================ */
(function () {
  "use strict";

  const ICONS = window.ANIIMO_ICONS || {};
  const STORE_KEY = "aniimo_overlay_markers_v1";

  /* ---------- armazenamento de marcadores calibrados (ajustes manuais) ---------- */
  function loadMarkers() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); }
    catch (e) { return {}; }
  }
  function saveMarkers(data) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) {}
  }
  function getSanctumMarkers(id) {
    const all = loadMarkers();
    return all[id] || [];
  }

  /* ---------- posições EXATAS extraídas do jogo (pmdata.bin) ---------- */
  const EXACT = window.ANIIMO_ICON_POSITIONS || { sanctums: {} };
  function getExactMarkers(id) {
    const s = EXACT.sanctums[String(id)];
    if (!s) return null;
    return s;
  }

  /* ---------- classe principal ---------- */
  class OverlayStage {
    constructor(root) {
      this.root = root;
      this.sanctum = null;
      this.isOpen = false;

      // estado visual
      this.opacity = 0.55;
      this.zoom = 1;
      this.rotation = 0;
      this.mode = "large"; // large | small
      this.scale = 1;

      // toggles de camadas
      this.layers = {
        bau: true, ovo: true, chave: true,
        porta_principal: true, porta_secundaria: true,
        desafio: true, boss: true
      };

      // calibração
      this.calibrating = false;
      this.calibType = "bau";

      // posição do jogador
      this.playerPos = null; // {x, y} em % do mapa

      this._build();
      this._bind();
    }

    /* ---------------- construção do DOM ---------------- */
    _build() {
      this.root.className = "stage-root";
      this.root.innerHTML = `
        <div class="stage mode-large" id="ovStage">
          <img class="map-img" id="ovMap" alt="">
          <div class="layer" id="ovLayer"></div>
          <div class="pos-marker" id="ovPlayer" style="display:none">
            <div class="dot">▶</div>
          </div>
        </div>

        <div class="toolbar" id="ovToolbar">
          <div class="panel">
            <h3>Santuário</h3>
            <div id="ovTitle" style="font-weight:600;font-size:14px">—</div>
            <div id="ovSub" style="color:var(--muted);font-size:12px;margin-top:2px"></div>
          </div>

          <div class="panel">
            <h3>Ícones</h3>
            <div class="toggles" id="ovToggles"></div>
          </div>

          <div class="panel">
            <h3>Visual</h3>
            <div class="row"><label>Opacidade</label>
              <input type="range" id="ovOpacity" min="0" max="100" value="55">
              <span class="val" id="ovOpacityVal">55</span></div>
            <div class="row"><label>Zoom</label>
              <input type="range" id="ovZoom" min="50" max="200" value="100">
              <span class="val" id="ovZoomVal">100</span></div>
            <div class="row"><label>Rotação</label>
              <input type="range" id="ovRot" min="-180" max="180" value="0">
              <span class="val" id="ovRotVal">0</span></div>
            <div class="row">
              <button id="ovModeLarge" class="small">Tela grande</button>
              <button id="ovModeSmall" class="small">Canto</button>
            </div>
          </div>

          <div class="panel">
            <h3>Localização</h3>
            <button id="ovLocate" class="primary small" style="width:100%">Capturar minimapa</button>
            <button id="ovClearPos" class="small" style="width:100%;margin-top:6px">Limpar posição</button>
            <div id="ovPosInfo" style="color:var(--muted);font-size:11px;margin-top:6px"></div>
          </div>

          <div class="panel">
            <h3>Calibrar ícones</h3>
            <div class="row">
              <select id="ovCalibType" style="flex:1"></select>
            </div>
            <button id="ovCalibMode" class="small" style="width:100%;margin-top:6px">Iniciar calibração</button>
            <button id="ovCalibClear" class="small danger" style="width:100%;margin-top:6px">Apagar marcadores</button>
          </div>

          <div class="panel">
            <button id="ovFluxar" class="small" style="width:100%">Flutuar sobre o jogo</button>
            <button id="ovClose" class="small danger" style="width:100%;margin-top:6px">Fechar overlay</button>
          </div>
        </div>

        <div class="status-pill" id="ovStatus">Overlay pronto</div>
        <div class="hint" id="ovHint" style="display:none"></div>
      `;

      this.stage = this.root.querySelector("#ovStage");
      this.mapImg = this.root.querySelector("#ovMap");
      this.layer = this.root.querySelector("#ovLayer");
      this.playerEl = this.root.querySelector("#ovPlayer");
      this.toolbar = this.root.querySelector("#ovToolbar");
      this.statusEl = this.root.querySelector("#ovStatus");
      this.hintEl = this.root.querySelector("#ovHint");

      // monta os toggles de ícones
      const togglesEl = this.root.querySelector("#ovToggles");
      togglesEl.innerHTML = Object.keys(ICONS).map(k => `
        <button data-layer="${k}" class="${this.layers[k] ? "" : "off"}">
          <img src="${ICONS[k].img}" alt="" onerror="this.style.visibility='hidden'">
          ${ICONS[k].label}
        </button>`).join("");

      // seletor de tipo de calibração
      const calibSel = this.root.querySelector("#ovCalibType");
      calibSel.innerHTML = Object.keys(ICONS).map(k =>
        `<option value="${k}">${ICONS[k].label}</option>`).join("");
    }

    /* ---------------- bindings ---------------- */
    _bind() {
      // arrasto do stage
      this._drag(this.stage);

      // toggles
      this.root.querySelector("#ovToggles").addEventListener("click", e => {
        const btn = e.target.closest("button[data-layer]");
        if (!btn) return;
        const k = btn.dataset.layer;
        this.layers[k] = !this.layers[k];
        btn.classList.toggle("off", !this.layers[k]);
        this._renderMarkers();
      });

      // sliders
      const op = this.root.querySelector("#ovOpacity");
      op.addEventListener("input", () => {
        this.opacity = op.value / 100;
        this.stage.style.opacity = this.opacity;
        this.root.querySelector("#ovOpacityVal").textContent = op.value;
      });
      const zo = this.root.querySelector("#ovZoom");
      zo.addEventListener("input", () => {
        this.zoom = zo.value / 100;
        this._applyTransform();
        this.root.querySelector("#ovZoomVal").textContent = zo.value;
      });
      const ro = this.root.querySelector("#ovRot");
      ro.addEventListener("input", () => {
        this.rotation = parseInt(ro.value, 10);
        this._applyTransform();
        this.root.querySelector("#ovRotVal").textContent = ro.value;
      });

      // modos
      this.root.querySelector("#ovModeLarge").addEventListener("click", () => this._setMode("large"));
      this.root.querySelector("#ovModeSmall").addEventListener("click", () => this._setMode("small"));

      // localização
      this.root.querySelector("#ovLocate").addEventListener("click", () => this._startCapture());
      this.root.querySelector("#ovClearPos").addEventListener("click", () => {
        this.playerPos = null;
        this.playerEl.style.display = "none";
        this._setPosInfo("");
      });

      // calibração
      this.root.querySelector("#ovCalibType").addEventListener("change", e => {
        this.calibType = e.target.value;
      });
      this.root.querySelector("#ovCalibMode").addEventListener("click", () => this._toggleCalib());
      this.root.querySelector("#ovCalibClear").addEventListener("click", () => this._clearMarkers());

      // flutuar / fechar
      this.root.querySelector("#ovFluxar").addEventListener("click", () => this._floatOnGame());
      this.root.querySelector("#ovClose").addEventListener("click", () => this.close());

      // toque no mapa (calibração ou posição)
      this.stage.addEventListener("click", e => this._onStageClick(e));

      // teclado
      document.addEventListener("keydown", e => {
        if (!this.isOpen) return;
        if (e.key === "Escape") this.close();
        else if (e.key === "+") this._adjustZoom(0.1);
        else if (e.key === "-") this._adjustZoom(-0.1);
        else if (e.key === "r" || e.key === "R") this._setMode(this.mode === "large" ? "small" : "large");
      });
    }

    _applyTransform() {
      this.stage.style.transform =
        `scale(${this.zoom}) rotate(${this.rotation}deg)`;
    }

    _adjustZoom(delta) {
      this.zoom = Math.min(2, Math.max(0.5, this.zoom + delta));
      const z = this.root.querySelector("#ovZoom");
      z.value = Math.round(this.zoom * 100);
      this.root.querySelector("#ovZoomVal").textContent = z.value;
      this._applyTransform();
    }

    _setMode(mode) {
      this.mode = mode;
      this.stage.classList.toggle("mode-large", mode === "large");
      this.stage.classList.toggle("mode-small", mode === "small");
      this.root.querySelector("#ovModeLarge").classList.toggle("active", mode === "large");
      this.root.querySelector("#ovModeSmall").classList.toggle("active", mode === "small");
      this._renderMarkers();
      this._positionPlayer();
    }

    /* ---------------- abertura / fechamento ---------------- */
    open(sanctum) {
      this.sanctum = sanctum;
      this.isOpen = true;
      this.root.classList.add("open");
      this.mapImg.src = sanctum.url;
      this.root.querySelector("#ovTitle").textContent = sanctum.title;
      const tier = (window.ANIIMO_TIERS || {})[sanctum.difficulty];
      this.root.querySelector("#ovSub").textContent =
        `Dificuldade: ${tier ? tier.label : sanctum.difficulty} · Cena ${sanctum.sceneId}`;
      this._setStatus("Overlay aberto");
      this._renderMarkers();
      this._setMode("large");
      // reseta controles
      this.root.querySelector("#ovOpacity").value = 55;
      this.root.querySelector("#ovZoom").value = 100;
      this.root.querySelector("#ovRot").value = 0;
      this.opacity = 0.55; this.zoom = 1; this.rotation = 0;
      this.stage.style.opacity = 0.55;
      this._applyTransform();
    }

    close() {
      this.isOpen = false;
      this.root.classList.remove("open");
      this._setStatus("Overlay fechado");
      this._hideHint();
    }

    _setStatus(text, detected) {
      this.statusEl.textContent = text;
      this.statusEl.classList.toggle("detected", !!detected);
    }

    _showHint(text) {
      this.hintEl.innerHTML = text;
      this.hintEl.style.display = "block";
    }
    _hideHint() { this.hintEl.style.display = "none"; }

    /* ---------------- render de marcadores ---------------- */
    _renderMarkers() {
      this.layer.innerHTML = "";
      if (!this.sanctum || !this.sanctum.id) return;

      // 1. posições EXATAS do jogo (pmdata.bin) — source of truth
      const exact = getExactMarkers(this.sanctum.id);
      if (exact) {
        for (const [layer, arr] of Object.entries(exact.markers)) {
          if (!this.layers[layer]) continue;
          const icon = ICONS[layer];
          if (!icon) continue;
          arr.forEach(m => this._addMarkerEl(layer, icon, m.x, m.y, false));
        }
        // marcadores calibrados manualmente (só ajustes do usuário)
        getSanctumMarkers(this.sanctum.id).forEach(m => {
          if (!this.layers[m.type]) return;
          const icon = ICONS[m.type];
          if (!icon) return;
          this._addMarkerEl(m.type, icon, m.x, m.y, true);
        });
        return;
      }

      // 2. fallback: só calibração manual (sanctum sem dados exatos)
      getSanctumMarkers(this.sanctum.id).forEach(m => {
        if (!this.layers[m.type]) return;
        const icon = ICONS[m.type];
        if (!icon) return;
        this._addMarkerEl(m.type, icon, m.x, m.y, true);
      });
    }

    _addMarkerEl(layer, icon, x, y, manual) {
      const el = document.createElement("div");
      el.className = "marker" + (manual ? " manual" : " exact");
      el.style.left = x + "%";
      el.style.top = y + "%";
      const size = 40;
      el.style.width = size + "px";
      el.style.height = size + "px";
      el.innerHTML = `<img src="${icon.img}" alt="${icon.label}" onerror="this.style.visibility='hidden'">
                       <span class="tip">${icon.label}</span>`;
      if (manual) {
        el.addEventListener("contextmenu", e => {
          e.preventDefault();
          this._removeMarker({ x, y, type: layer });
        });
      }
      this.layer.appendChild(el);
    }

    _removeMarker(marker) {
      const all = loadMarkers();
      if (!all[this.sanctum.id]) return;
      all[this.sanctum.id] = all[this.sanctum.id].filter(m =>
        !(m.x === marker.x && m.y === marker.y && m.type === marker.type));
      saveMarkers(all);
      this._renderMarkers();
    }

    _clearMarkers() {
      if (!this.sanctum) return;
      const all = loadMarkers();
      delete all[this.sanctum.id];
      saveMarkers(all);
      this._renderMarkers();
      this._setStatus("Marcadores apagados");
    }

    /* ---------------- calibração ---------------- */
    _toggleCalib() {
      this.calibrating = !this.calibrating;
      const btn = this.root.querySelector("#ovCalibMode");
      if (this.calibrating) {
        this.calibType = this.root.querySelector("#ovCalibType").value;
        btn.textContent = "Finalizar calibração";
        btn.classList.add("active");
        this._showHint(`Calibrando <b>${ICONS[this.calibType].label}</b> · clique no mapa para posicionar · botão direito para remover`);
        this.stage.style.cursor = "crosshair";
      } else {
        btn.textContent = "Iniciar calibração";
        btn.classList.remove("active");
        this._hideHint();
        this.stage.style.cursor = "";
      }
    }

    _onStageClick(e) {
      if (!this.sanctum) return;
      const rect = this.stage.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      if (x < 0 || y < 0 || x > 100 || y > 100) return;

      if (this.calibrating) {
        const all = loadMarkers();
        if (!all[this.sanctum.id]) all[this.sanctum.id] = [];
        all[this.sanctum.id].push({ type: this.calibType, x: Math.round(x), y: Math.round(y), size: 40 });
        saveMarkers(all);
        this._renderMarkers();
        this._setStatus(`Marcador ${ICONS[this.calibType].label} adicionado`);
      } else if (e.altKey) {
        // clique com Alt = define posição do jogador
        this.playerPos = { x, y };
        this._positionPlayer();
        this._setPosInfo(`Sua posição: ${Math.round(x)}%, ${Math.round(y)}%`);
      }
    }

    /* ---------------- posição do jogador ---------------- */
    _positionPlayer() {
      if (!this.playerPos) { this.playerEl.style.display = "none"; return; }
      this.playerEl.style.display = "block";
      this.playerEl.style.left = this.playerPos.x + "%";
      this.playerEl.style.top = this.playerPos.y + "%";
    }
    _setPosInfo(text) {
      this.root.querySelector("#ovPosInfo").textContent = text;
    }

    /* ---------------- leitura de localização (captura) ---------------- */
    async _startCapture() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        this._setStatus("Captura não suportada neste navegador");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        this._openCapture(stream);
      } catch (e) {
        this._setStatus("Captura cancelada");
      }
    }

    _openCapture(stream) {
      const ov = document.createElement("div");
      ov.className = "capture-overlay open";
      ov.innerHTML = `
        <video id="capVideo" autoplay muted playsinline></video>
        <div class="capture-hint">Arraste uma caixa sobre o <b>minimapa</b> do jogo. Em seguida clique em “Confirmar”.</div>
        <div class="capture-box" id="capBox" style="display:none"></div>
        <div class="capture-actions">
          <button id="capCancel">Cancelar</button>
          <button id="capConfirm" class="primary">Confirmar minimapa</button>
        </div>`;
      document.body.appendChild(ov);
      const video = ov.querySelector("#capVideo");
      video.srcObject = stream;
      const box = ov.querySelector("#capBox");

      let drag = null;
      ov.addEventListener("mousedown", e => {
        if (e.target.closest(".capture-actions") || e.target.closest(".capture-hint")) return;
        const r = video.getBoundingClientRect();
        drag = { x0: e.clientX - r.left, y0: e.clientY - r.top, x1: e.clientX - r.left, y1: e.clientY - r.top };
        box.style.display = "block";
        box.style.left = drag.x0 + "px"; box.style.top = drag.y0 + "px";
        box.style.width = "0px"; box.style.height = "0px";
      });
      window.addEventListener("mousemove", e => {
        if (!drag) return;
        const r = video.getBoundingClientRect();
        drag.x1 = e.clientX - r.left; drag.y1 = e.clientY - r.top;
        const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
        const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
        box.style.left = x + "px"; box.style.top = y + "px";
        box.style.width = w + "px"; box.style.height = h + "px";
      });
      window.addEventListener("mouseup", () => { drag = null; });

      const cleanup = () => {
        stream.getTracks().forEach(t => t.stop());
        ov.remove();
      };
      ov.querySelector("#capCancel").addEventListener("click", cleanup);
      ov.querySelector("#capConfirm").addEventListener("click", () => {
        if (!drag) { cleanup(); return; }
        const r = video.getBoundingClientRect();
        const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
        const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
        if (w < 20 || h < 20) { cleanup(); return; }
        // extrai o crop do minimapa para um canvas (vídeo é mesma origem → pode ler)
        try {
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(w); canvas.height = Math.round(h);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(video, x, y, w, h, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/png");
          cleanup();
          this._matchMinimap(dataUrl);
        } catch (err) {
          cleanup();
          this._setStatus("Não foi possível ler a captura (tamper de segurança)");
        }
      });
    }

    /* converte o crop do minimapa e pede ao usuário para escolher o Santuário.
       Mesma ideia do palace-finder: reconhecer qual mapa você está pelo minimapa. */
    _matchMinimap(dataUrl) {
      const ov = document.createElement("div");
      ov.className = "capture-overlay open";
      ov.style.background = "rgba(15,17,23,.92)";
      ov.innerHTML = `
        <div style="position:absolute;inset:0;display:grid;place-items:center;padding:24px">
          <div style="max-width:520px;width:100%">
            <h2 style="margin:0 0 4px">Minimapa capturado</h2>
            <p style="color:var(--muted);margin:0 0 16px;font-size:14px">
              Clique no Santuário que corresponde ao minimapa que você capturou.
              O overlay abrirá com o mapa e você alinha a sua posição.</p>
            <img id="mmImg" src="${dataUrl}" style="max-width:100%;border:1px solid var(--line);border-radius:8px;margin-bottom:16px;display:block">
            <div id="mmGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px;max-height:300px;overflow:auto"></div>
            <div style="display:flex;gap:10px;margin-top:16px;justify-content:center">
              <button id="mmCancel">Cancelar</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(ov);

      const grid = ov.querySelector("#mmGrid");
      const sanctums = (window.SANCTUMS_DATA && window.SANCTUMS_DATA.sanctums) || [];
      sanctums.forEach(s => {
        const c = document.createElement("div");
        c.style.cssText = "cursor:pointer;text-align:center;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px";
        c.innerHTML = `<img src="${s.url}" style="width:100%;aspect-ratio:1;object-fit:contain;border-radius:4px;background:#0b0d13">
                        <div style="font-size:12px;margin-top:4px">#${s.id}</div>`;
        c.addEventListener("click", () => {
          ov.remove();
          this.open(s);
          this._setStatus("Santuário identificado pelo minimapa", true);
          this._showHint("Alinho o overlay sobre o minimapa e clique com <b>Alt</b> no mapa para marcar sua posição.");
        });
        grid.appendChild(c);
      });
      ov.querySelector("#mmCancel").addEventListener("click", () => ov.remove());
    }

    /* ---------------- flutuar sobre o jogo (Document PiP) ---------------- */
    async _floatOnGame() {
      if (!document.documentElement.requestPictureInPicture) {
        this._setStatus("Document PiP só no Chrome/Edge desktop");
        return;
      }
      try {
        await document.documentElement.requestPictureInPicture();
      } catch (e) {
        this._setStatus("Não foi possível flutuar");
      }
    }

    /* ---------------- arrasto ---------------- */
    _drag(el) {
      let drag = null;
      el.addEventListener("mousedown", e => {
        if (e.target.closest(".toolbar") || e.target.closest(".marker") || e.target.closest(".pos-marker")) return;
        if (e.button !== 0) return;
        drag = { x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop };
        el.classList.add("dragging");
        e.preventDefault();
      });
      window.addEventListener("mousemove", e => {
        if (!drag) return;
        el.style.left = (drag.left + e.clientX - drag.x) + "px";
        el.style.top = (drag.top + e.clientY - drag.y) + "px";
      });
      window.addEventListener("mouseup", () => {
        drag = null;
        el.classList.remove("dragging");
      });
    }
  }

  window.OverlayStage = OverlayStage;
})();
