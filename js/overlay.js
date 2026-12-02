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

      // posição do jogador (em % do minimapa) + direção do movimento (graus)
      this.playerPos = null;
      this.playerHeading = null;  // seta ▶ gira p/ onde você está indo
      this._downXY = null;        // distingue clique de arrasto no palco

    // estabilidade da detecção (o resultado precisa aparecer2x seguidas)
    this._detStreakId = null;
    this._detStreakN = 0;
    this._lastSearchStatus = 0;

    // rastreio de posição: mapa (M) vs minimapa do canto superior esquerdo
    this._lastBigConfident = 0; // ts da última passada confiante da tela M
    this._terrScale = null;     // escala do minimapa p/ o ref (match terreno)
    this._lastTerrain = 0;      // ts do último match de terreno
    this._posSource = null;     // de onde veio a última posição

      // detecção contínua automática
      this._detecting = false;
      this._overlayOnGame = false;  // janela flutuante aberta sobre o jogo (abre num clique)
      this._pipWin = null;          // janela SEPARADA sempre no topo (Document PiP)
      this._popupWin = null;        // fallback: janela separada comum (window.open)
      this._bc = null;              // canal p/ sincronizar a janela separada
      this._isPopup = false;        // true = esta instância É a janela separada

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
          <div class="ph" id="ovPh" hidden>
            <div class="ph-title">🎯 Mapa ainda não identificado</div>
            <div class="ph-text">Inicie a detecção: o app descobre o Santuário sozinho e o mapa aparece aqui.</div>
            <button id="ovPhDetect" class="primary small">Iniciar detecção automática</button>
            <button id="ovPhFloat" class="small">Sobrepor ao jogo</button>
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
            <label class="checkrow"><input type="checkbox" id="ovOverlay"> Sobrepor ao jogo</label>
            <button id="ovLocate" class="primary small" style="width:100%">Iniciar detecção automática</button>
            <button id="ovFloatNow" class="small" style="width:100%;margin-top:6px">🗗 Mapa flutuante</button>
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
        this._postState({ t: "layers", layers: Object.assign({}, this.layers) });
      });

      // sliders
      const op = this.root.querySelector("#ovOpacity");
      op.addEventListener("input", () => {
        // controla a TRANSPARENCIA DO MAPA (não do stage) — assim o mapa
        // fica enxergado e os marcadores permanecem nítidos sobre o jogo
        this.opacity = op.value / 100;
        this.mapImg.style.opacity = this.opacity;
        this.root.querySelector("#ovOpacityVal").textContent = op.value;
        this._postState({ t: "opacity", v: this.opacity });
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

      // localização (detecção contínua automática — alterna iniciar/parar)
      this._locateBtn = this.root.querySelector("#ovLocate");
      this._locateBtn.addEventListener("click", () => this._startCapture());
      // opção "Sobrepor ao jogo": abre a janela SEPARADA sempre por cima do
      // jogo (o navegador exige um clique para abrir a janela flutuante)
      const overlayChk = this.root.querySelector("#ovOverlay");
      if (overlayChk) {
        overlayChk.checked = this._overlayOnGame;
        overlayChk.addEventListener("change", async () => {
          if (overlayChk.checked) {
            const ok = await this._floatOnGame();
            if (!ok) { overlayChk.checked = false; this._overlayOnGame = false; }
          } else {
            this._closeFloat();
          }
        });
      }
      // botões GRANDES no centro do mapa (sem santuário aberto ainda)
      const phDetect = this.root.querySelector("#ovPhDetect");
      if (phDetect) phDetect.addEventListener("click", e => {
        e.stopPropagation();
        this._startCapture();
      });
      const phFloat = this.root.querySelector("#ovPhFloat");
      if (phFloat) phFloat.addEventListener("click", e => {
        e.stopPropagation();
        this._floatOnGame();
      });
      // canal de mensagem para sincronizar uma janela separada (window.open)
      try {
        this._bc = new BroadcastChannel("aniimo-overlay");
        this._bc.onmessage = ev => {
          if (ev.data && ev.data.t === "bye" && this._popupWin) {
            this._popupWin = null;
            this._setFloatUI(false);
            this._setStatus("Janela separada fechada");
          }
        };
      } catch (e) { this._bc = null; }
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

      // flutuar / fechar — janela separada sempre por cima do jogo
      this.root.querySelector("#ovFluxar").addEventListener("click", () => this._toggleFloat());
      const floatNow = this.root.querySelector("#ovFloatNow");
      if (floatNow) floatNow.addEventListener("click", () => this._toggleFloat());
      this.root.querySelector("#ovClose").addEventListener("click", () => this.close());

      // toque no mapa (calibração ou posição)
      this.stage.addEventListener("click", e => this._onStageClick(e));

      // tamanho dos marcadores se adapta quando a tela/janela é redimensionada
      window.addEventListener("resize", () => this._updateMarkerSize());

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

    /* janela onde o mapa está agora (principal ou flutuante) */
    _view() {
      try {
        const v = this.stage && this.stage.ownerDocument && this.stage.ownerDocument.defaultView;
        if (v) return v;
      } catch (e) {}
      return window;
    }

    /* centraliza o mapa na viewport da janela atual (principal ou flutuante) */
    _centerStage() {
      const view = this._view();
      const w = this.stage.offsetWidth || 640;
      const h = this.stage.offsetHeight || 640;
      this.stage.style.left = Math.max(0, Math.round((view.innerWidth - w) / 2)) + "px";
      this.stage.style.top = Math.max(0, Math.round((view.innerHeight - h) / 2)) + "px";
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
      // o tamanho do mapa mudou → recalcula o tamanho dos marcadores
      this._updateMarkerSize();
      this._positionPlayer();
    }

    /* ---------------- abertura / fechamento ---------------- */
    /* carrega a imagem do mapa com cadeia de fallback:
       LOCAL (maps/, mesmo domínio — rápido e sempre disponível) →
       direto (aniimo.kr) → proxy weserv → espelho wsrv. Se um falhar,
       o próximo entra — a arte nunca fica em branco por causa de1 fonte. */
    _setMapImg(sanctum) {
      const url = sanctum.url;
      const b = String(url).replace(/^https?:\/\//, "");
      const chain = [
        "maps/" + sanctum.map,   // local (repo) — primeira escolha
        url,
        "https://images.weserv.nl/?url=" + b + "&w=1024",
        "https://wsrv.nl/?url=" + b + "&w=1024"
      ];
      let i = 0;
      const img = this.mapImg;
      img.onerror = () => {
        i++;
        if (i < chain.length) img.src = chain[i];
        else img.onerror = null;
      };
      img.src = chain[0];
    }

    /* carrega os32 mapas em segundo plano (idempotente) —3 em paralelo */
    _startPreload() {
      const m = window.ANIIMO_MATCH;
      if (!m || !m.preload || !window.SANCTUMS_DATA) return;
      m.preload(window.SANCTUMS_DATA, p => {
        if (!this._detecting && !this._detectSanctumId) {
          this._setStatus("Carregando mapas… " + p.ready + "/" + p.total);
        }
      });
    }

    open(sanctum) {
      this.sanctum = sanctum;
      this.isOpen = true;
      this.root.classList.add("open");
      const ph = this.root.querySelector("#ovPh");
      if (ph) ph.hidden = true;
      this._setMapImg(sanctum);
      // mapa novo → estado de rastreio antigo não serve
      this.playerPos = null;
      this.playerHeading = null;
      this._terrScale = null;
      this._lastBigConfident = 0;
      this._lastTerrain = 0;
      this._positionPlayer();
      this.root.querySelector("#ovTitle").textContent = sanctum.title;
      const tier = (window.ANIIMO_TIERS || {})[sanctum.difficulty];
      this.root.querySelector("#ovSub").textContent =
        `Dificuldade: ${tier ? tier.label : sanctum.difficulty} · Cena ${sanctum.sceneId}`;
      this._setStatus("Overlay aberto");
      this._renderMarkers();
      this._setMode("large");
      this._centerStage();
      // reseta controles
      this.root.querySelector("#ovOpacity").value = 60;
      this.root.querySelector("#ovZoom").value = 100;
      this.root.querySelector("#ovRot").value = 0;
      this.opacity = 0.6; this.zoom = 1; this.rotation = 0;
      this.mapImg.style.opacity = 0.6;
      this._applyTransform();
      // avisa uma eventual janela separada (window.open) para abrir o mesmo mapa
      this._postState({ t: "open", id: sanctum.id });
    }

    /* Entra no modo DETECTAR: abre o overlay sem sanctum nenhum e já aponta
       para a captura da minimapa. O app identifica sozinho qual mapa é.
       Esta é a porta de entrada principal — não exige escolher um mapa. */
    entrarDetec() {
      this.sanctum = null;
      this.isOpen = true;
      this.root.classList.add("open");
      const ph = this.root.querySelector("#ovPh");
      if (ph) ph.hidden = false;   // mostra os botões grandes no centro do mapa
      this.mapImg.src = "";
      this.layer.innerHTML = "";
      this.root.querySelector("#ovTitle").textContent = "Identificação automática";
      this.root.querySelector("#ovSub").textContent =
        "Capture a minimapa — o app descobre qual Santuário você está.";
      this._setStatus("Compartilhe a tela para detectar");
      // começa a carregar os32 mapas AGORA (em segundo plano) — na hora da
      // detecção eles já estão prontos e o reconhecimento fica rápido.
      this._startPreload();
      this._showHint(
        "1) Jogo em <b>janela ou tela cheia sem bordas</b>. " +
        "2) <b>Iniciar detecção automática</b> → compartilhe a tela. " +
        "3) <b>Abra o mapa do jogo (M) uma vez</b> — é ali que o app identifica o Santuário " +
        "(pode fechar em seguida: a posição continua pelo minimapa do canto superior esquerdo). " +
        "4) <b>🗗 Mapa flutuante</b> abre o mapa por cima do jogo. " +
        "Sem M? Clique no mapa para marcar onde você está — o app prende no ponto exato."
      );
      this._setMode("large");
      this._centerStage();
      this.root.querySelector("#ovOpacity").value = 60;
      this.root.querySelector("#ovZoom").value = 100;
      this.root.querySelector("#ovRot").value = 0;
      this.opacity = 0.6; this.zoom = 1; this.rotation = 0;
      this.mapImg.style.opacity = 0.6;
      this._applyTransform();
    }

    close() {
      this._closeFloat();
      this.isOpen = false;
      this.root.classList.remove("open");
      this._setStatus("Overlay fechado");
      this._hideHint();
      this._postState({ t: "close" });
      // se esta instância É a janela separada (Ex.: Escape), fecha a própria janela
      if (this._isPopup) { try { window.close(); } catch (e) {} }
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
      this._updateMarkerSize();
    }

    /* Tamanho dos ícones: MENOR e proporcional ao mapa — todos cabem na
       tela sem cortar e sem precisar rolar, em qualquer resolução. */
    _markerPx() {
      const w = this.stage.offsetWidth || 0;
      if (!w) return 24;
      // 3.4% do lado do mapa, limitado a 14–40px
      return Math.max(14, Math.min(40, Math.round(w * 0.034)));
    }

    _updateMarkerSize() {
      const w = this.stage.offsetWidth || 0;
      if (!w) return;
      // tamanho controlado pelo CSS via --marker-size
      this.stage.style.setProperty("--marker-size", this._markerPx() + "px");
      // reposiciona os marcadores já renderizados com a nova margem de borda
      this.layer.querySelectorAll(".marker").forEach(el => {
        this._positionMarker(el, parseFloat(el.dataset.x), parseFloat(el.dataset.y));
      });
    }

    _addMarkerEl(layer, icon, x, y, manual) {
      const el = document.createElement("div");
      el.className = "marker" + (manual ? " manual" : " exact");
      // guarda a posição original (% do mapa) para o restrição de borda
      el.dataset.x = x;
      el.dataset.y = y;
      this._positionMarker(el, x, y);
      // tamanho controlado pelo CSS via --marker-size (proporcional ao mapa)
      el.dataset.layer = layer;
      el.innerHTML = `<img src="${icon.img}" alt="${icon.label}" onerror="this.style.display='none';this.parentElement.classList.add('img-failed')">
                       <span class="dot-fallback">${icon.label.slice(0, 1)}</span>
                       <span class="tip">${icon.label}</span>`;
      if (manual) {
        el.addEventListener("contextmenu", e => {
          e.preventDefault();
          this._removeMarker({ x, y, type: layer });
        });
      }
      this.layer.appendChild(el);
    }

    /* Posiciona um marcador em % do mapa, RESTRINO para ele não sair pelas
       bordas: o ícone é centralizado no ponto (translate -50%), então um ícone
       em x=0% teria metade cortada. A margem é metade do tamanho do ícone
       em % do mapa, de modo que TODO o ícone fica dentro do mapa. */
    _positionMarker(el, x, y) {
      const margin = this._markerMarginPct();
      const cx = Math.max(margin, Math.min(100 - margin, x));
      const cy = Math.max(margin, Math.min(100 - margin, y));
      el.style.left = cx + "%";
      el.style.top = cy + "%";
    }

    /* Margem de segurança em % do mapa = metade do ícone em % do lado do mapa
       (mesmo cálculo do tamanho — ícones menores, menos empilhamento nas bordas) */
    _markerMarginPct() {
      const w = this.stage.offsetWidth || 0;
      if (!w) return 3;
      return ((this._markerPx() / 2) / w) * 100;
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
      // clique que foi parte de um ARRASTO do mapa não conta como clique
      if (this._downXY) {
        const dx = e.clientX - this._downXY.x, dy = e.clientY - this._downXY.y;
        if (dx * dx + dy * dy > 36) return; // moveu >6px
      }

      if (this.calibrating) {
        const all = loadMarkers();
        if (!all[this.sanctum.id]) all[this.sanctum.id] = [];
        all[this.sanctum.id].push({ type: this.calibType, x: Math.round(x), y: Math.round(y), size: 40 });
        saveMarkers(all);
        this._renderMarkers();
        this._setStatus(`Marcador ${ICONS[this.calibType].label} adicionado`);
      } else {
        // clique simples = "é aqui que eu tô" — vira âncora: o match de
        // terreno do minimapa prende no ponto exato a partir dele
        // (estilo MOANIIMO: toque mais ou menos, ele acha sozinho).
        this.playerPos = null;          // sem delta → não inventa direção
        this.playerHeading = null;
        this._terrScale = null;         // reancora a escala do minimapa
        this._setPlayerPos(x, y, "clique");
      }
    }

    /* ---------------- posição do jogador ---------------- */
    _positionPlayer() {
      if (!this.playerPos) {
        this.playerEl.style.display = "none";
        this._postState({ t: "pos", x: null, y: null });
        return;
      }
      this.playerEl.style.display = "block";
      const m = this._markerMarginPct();
      this.playerEl.style.left = Math.max(m, Math.min(100 - m, this.playerPos.x)) + "%";
      this.playerEl.style.top = Math.max(m, Math.min(100 - m, this.playerPos.y)) + "%";
      // a seta ▶ gira para onde você está indo (0°=leste, y p/ baixo=sul)
      this.playerEl.style.transform =
        "translate(-50%,-50%) rotate(" + Math.round(this.playerHeading || 0) + "deg)";
      this._postState({
        t: "pos", x: this.playerPos.x, y: this.playerPos.y,
        h: this.playerHeading
      });
    }

    /* envia o estado atual para a janela separada (window.open).
       A janela separada NÃO reenvia (ela é a leitora) — evita eco em loop. */
    _postState(msg) {
      if (this._isPopup || !this._bc) return;
      try { this._bc.postMessage(msg); } catch (e) {}
    }
    _setPosInfo(text) {
      this.root.querySelector("#ovPosInfo").textContent = text;
    }

    /* ---------------- leitura AUTOMÁTICA contínua (estilo MOANIIMO) ----------------
       Compartilha a tela uma vez e o app lê o minimapa sozinho, em tempo
       real: identifica o Sanctum ao entrar na dungeon, acompanha a posição
       do jogador e troca de Sanctum automaticamente. Nenhuma caixa a arrastar
       nem confirmação — tudo automático. */
    async _startCapture() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        this._setStatus("Detecção contínua só no Chrome/Edge desktop");
        return;
      }
      if (this._detecting) { this._stopDetect(); return; }   // alterna: para a detecção
      const floatWasOpen = this._floatOpen();
      try {
        // 1) compartilha a tela e 2) ABRE A JANELA FLUTUANTE no MESMO clique —
        // o navegador exige um clique para a janela sempre-no-topo, então ela
        // é pedida junto do compartilhamento (o mapa já nasce sobre o jogo).
        const streamP = navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        this._floatOnGame().catch(() => {});
        const stream = await streamP;
        this._detectStream = stream;
        this._detectVideo = document.createElement("video");
        this._detectVideo.srcObject = stream;
        this._detectVideo.muted = true;
        this._detectVideo.playsInline = true;
        this._detectVideo.style.cssText = "position:fixed;width:16px;height:16px;opacity:0;pointer-events:none;z-index:-1";
        document.body.appendChild(this._detectVideo);
        await this._detectVideo.play();

        this._detecting = true;
        this._detectCanvas = document.createElement("canvas");
        this._detectSanctumId = null;   // sanctum atual detectado
        this._detectRect = null;        // retângulo do minimapa na tela (fração)
        if (this._locateBtn) this._locateBtn.textContent = "Parar detecção";
        this._setStatus("Detectando minimapa automaticamente…");
        this._startPreload(); // garante os mapas carregando (progresso visível)
        this._showHint(this._floatOpen()
          ? "Janela do mapa aberta POR CIMA do jogo. O app identifica sozinho o Santuário (1–2s) e acompanha posição e direção."
          : "Compartilhando a tela. Agora clique em <b>🗗 Mapa flutuante</b> — o mapa abre por cima do jogo. " +
            "Identificação automática em ~1–2s; seta acompanha posição e direção. " +
            "(Jogo em janela ou tela cheia sem bordas.)");
        this._detectLoop();
        // se o usuário para a tela compartilhada, para a detecção
        stream.getVideoTracks()[0].addEventListener("ended", () => this._stopDetect());
      } catch (e) {
        this._setStatus("Compartilhamento de tela cancelado");
        // cancelou a tela e a flutuante foi aberta só agora → fecha de novo
        if (!floatWasOpen) this._closeFloat();
      }
    }

    /* loop contínuo: amostra frames da tela, detecta o minimapa e a posição */
    async _detectLoop() {
      if (!this._detecting) return;
      const video = this._detectVideo;
      const canvas = this._detectCanvas;
      const sanctums = (window.SANCTUMS_DATA && window.SANCTUMS_DATA.sanctums) || [];

      // só detecta o sanctum com essa frequência (não a cada frame — pesado)
      let lastDetect = 0;
      try {
        while (this._detecting && video.readyState >= 2) {
          const now = performance.now();
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(video, 0, 0);

          // (a) detecção do Sanctum — a cada700ms (rápido) + confirmação2x
          // seguidas dentro de _handleDetect (estabilidade mata falso positivo).
          // Com o frame em mãos, o _handleDetect também captura a seta do
          // jogador na tela do mapa (M) = posição absoluta.
          if (now - lastDetect > 700) {
            lastDetect = now;
            try {
              const det = await window.ANIIMO_MATCH.detectMinimap(canvas, sanctums);
              this._handleDetect(det, sanctums, canvas);
            } catch (e) { /* erro de leitura — ignora e segue */ }
          }

          // (b) posição via MINIMAPA do canto superior esquerdo (M fechado):
          // match de terreno contra o mapa, com âncora na última posição.
          if (this._detectSanctumId && this.sanctum && this.playerPos &&
              now - this._lastTerrain > 800) {
            const mOpen = this._lastBigConfident && (now - this._lastBigConfident < 1500);
            if (!mOpen) {
              this._lastTerrain = now;
              try {
                const ex = window.ANIIMO_MATCH.extractMinimap(canvas);
                if (ex) {
                  const REF = window.ANIIMO_MATCH.REF;
                  // race c/ timeout: rede lenta nunca trava o loop de detecção
                  const ref = await Promise.race([
                    window.ANIIMO_MATCH.getRefGray(this.sanctum),
                    new Promise(r => setTimeout(() => r(null), 8000))
                  ]);
                  if (!ref) throw new Error("ref não carregou");
                  const m = window.ANIIMO_MATCH.matchTerrain(
                    ref, REF, ex.gray, ex.T, ex.mask,
                    { x: (this.playerPos.x / 100) * REF,
                      y: (this.playerPos.y / 100) * REF },
                    this._terrScale);
                  if (m) {
                    this._terrScale = m.scale;
                    this._setPlayerPos((m.x / REF) * 100, (m.y / REF) * 100, "minimapa");
                  }
                }
              } catch (e) { /* ignora erro de leitura */ }
            }
          }

          // pausa leve para não saturar (no relógio da janela flutuante, se aberta)
          await new Promise(r => this._sched(r, 120));
        }
      } finally {
        this._detecting = false;
      }
    }

    /* avalia um resultado do detectMinimap (fora do loop → testável).
       REGRA DE OURO: o mesmo id confiável precisa aparecer2x seguidas para
       abrir (2 passes ≈0,7–1,4s — rápido e estável). Enquanto isso mostra
       progresso real: "Procurando… melhor #35 0.63 (12/32 mapas)". */
    _handleDetect(det, sanctums, canvas) {
      if (!det) return;
      if (!this._detectSanctumId) {
        const now = Date.now();
        if (now - this._lastSearchStatus > 1200) {
          this._lastSearchStatus = now;
          if (det.id != null) {
            this._setStatus("Procurando… melhor #" + det.id + " " +
              Number(det.score || 0).toFixed(2) +
              " (" + det.ready + "/" + det.total + " mapas)");
          } else if (det.total) {
            this._setStatus("Procurando… mapas " + det.ready + "/" + det.total);
          }
        }
      }
      if (!det.confident || det.id == null) {
        this._detStreakId = null;
        this._detStreakN = 0;
        return;
      }
      if (det.id === this._detStreakId) this._detStreakN++;
      else { this._detStreakId = det.id; this._detStreakN = 1; }

      if (det.id === this._detectSanctumId) {
        if (det.rect) this._detectRect = det.rect; // segue o retângulo do mapa
      } else {
        if (this._detStreakN < 2) return; // confirmação:2x seguidas
        const s = (sanctums || []).find(x => x.id === det.id);
        if (!s) return;
        this._detectSanctumId = det.id;
        this._detectRect = det.rect;
        this.open(s);
        this._setStatus("Santuário #" + det.id + " detectado", true);
        this._showHint("Santuário <b>#" + det.id + "</b> identificado automaticamente. " +
          "Acompanhando sua posição e direção." +
          (this._floatOpen()
            ? ""
            : " Clique em <b>🗗 Mapa flutuante</b> para ver por cima do jogo."));
      }

      // MAPA (M) ABERTO AGORA — passada confiante = a tela mostra o plano.
      // A seta amarela do jogador DENTRO do retângulo = posição absoluta.
      if (canvas && this._detectRect) {
        this._lastBigConfident = Date.now();
        try {
          const rect = this._detectRect;
          const W = canvas.width, H = canvas.height;
          const rw = Math.max(8, Math.round(rect.w * W));
          const rh = Math.max(8, Math.round(rect.h * H));
          const rx = Math.round(rect.x * W), ry = Math.round(rect.y * H);
          if (rx >= 0 && ry >= 0 && rx + rw <= W && ry + rh <= H) {
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            const imgd = ctx.getImageData(rx, ry, rw, rh);
            // sem fallback de brilho: no mapa só vale a seta (amarela/vermelha)
            const p = window.ANIIMO_MATCH.trackPlayerCore(imgd.data, rw, rh, null, false);
            if (p && p.n >= 4) {
              this._setPlayerPos(
                rect.x + (p.x / 100) * rect.w,
                rect.y + (p.y / 100) * rect.h,
                "mapa (M)");
            }
          }
        } catch (e) { /* sem leitura — ignora */ }
      }
    }

    /* define a posição do jogador: deriva a DIREÇÃO pelo movimento,
       renderiza a seta rotacionada e atualiza o painel com a fonte. */
    _setPlayerPos(x, y, source) {
      const prev = this.playerPos;
      if (prev) {
        const dx = x - prev.x, dy = y - prev.y;
        if (dx * dx + dy * dy > 0.16) { // moveu >0,4% do mapa
          const ang = Math.atan2(dy, dx) * 180 / Math.PI;
          if (this.playerHeading == null) this.playerHeading = ang;
          else {
            let d = ang - this.playerHeading;
            while (d > 180) d -= 360;
            while (d < -180) d += 360;
            this.playerHeading += d * 0.35; // suaviza o giro
          }
        }
      }
      this.playerPos = { x, y };
      if (source) this._posSource = source;
      this._positionPlayer();
      this._setPosInfo("Santuário #" + this._detectSanctumId +
        " · posição " + Math.round(x) + "%, " + Math.round(y) + "%" +
        (this._posSource ? " · via " + this._posSource : "") +
        (this.playerHeading != null ? " · " + this._dirWord(this.playerHeading) : ""));
    }

    /* direção do movimento em palavras (0°=leste, y p/ baixo=sul) */
    _dirWord(deg) {
      const dirs = ["leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste", "norte", "nordeste"];
      const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
      return "indo p/ " + dirs[i];
    }

    _stopDetect() {
      this._detecting = false;
      if (this._detectStream) {
        this._detectStream.getTracks().forEach(t => t.stop());
        this._detectStream = null;
      }
      if (this._detectVideo) { this._detectVideo.remove(); this._detectVideo = null; }
      this._detectSanctumId = null;
      this._detectRect = null;
      if (this._locateBtn) this._locateBtn.textContent = "Iniciar detecção automática";
      this._setStatus("Detecção parada");
      this._hideHint();
    }

    /* converte o crop do minimapa e IDENTIFICA AUTOMATICAMENTE qual sanctum é.
       Mesma ideia do palace-finder: reconhecer qual mapa você está pelo minimapa,
       sem precisar escolher manualmente. */
    async _matchMinimap(dataUrl) {
      this._setStatus("Identificando o mapa…");
      const sanctums = (window.SANCTUMS_DATA && window.SANCTUMS_DATA.sanctums) || [];
      let result;
      try {
        result = await window.ANIIMO_MATCH.identify(dataUrl, sanctums);
      } catch (e) {
        this._setStatus("Falha na identificação: " + e.message);
        return;
      }

      const bestSanctum = sanctums.find(s => s.id === result.best.id);
      if (bestSanctum) {
        this.open(bestSanctum);
        if (result.confident) {
          this._setStatus("Mapa identificado: Santuário #" + bestSanctum.id, true);
          this._showHint("Santuário <b>#" + bestSanctum.id + "</b> identificado automaticamente. " +
            "Alinho o overlay sobre o jogo. Clique com <b>Alt</b> no mapa para marcar sua posição.");
        } else {
          this._setStatus("Mapa mais provável: Santuário #" + bestSanctum.id, true);
          this._showHint("Identificou <b>Santuário #" + bestSanctum.id + "</b> (pouca exploração). " +
            "Confira se está certo; você pode reabrir a captura para outro.");
        }
      } else {
        this._setStatus("Não conseguiu identificar o mapa");
      }
    }

    /* ---------------- janela SEPARADA sobre o jogo (Document PiP) ---------------
       Abre uma janela do navegador SEMPRE POR CIMA do jogo — nunca atrás,
       mesmo com o jogo em tela grande — contendo só o mapa, com fundo
       transparente. O mapa continua atualizando sozinho (santuário detectado,
       posição do jogador) porque é a MESMA página movida para a janela.
       Limite do navegador: abrir a janela exige um clique — por isso ela abre
       junto do clique em "Iniciar detecção automática" ou de "Sobrepor ao jogo". */
    async _floatOnGame() {
      if (this._floatOpen()) return true;
      const dpi = window.documentPictureInPicture;
      if (dpi && dpi.requestWindow) {
        try {
          const sw = Math.round(this.stage.offsetWidth || 640);
          const sh = Math.round(this.stage.offsetHeight || 640);
          let pip;
          try {
            pip = await dpi.requestWindow({
              width: Math.min(sw + 24, (window.screen && window.screen.availWidth) || 1280),
              height: Math.min(sh + 56, (window.screen && window.screen.availHeight) || 800)
            });
          } catch (e1) {
            // segunda tentativa sem as opções de tamanho
            console.error("Document PiP (com tamanho) falhou:", e1);
            pip = await dpi.requestWindow();
          }
          this._pipWin = pip;
          const pdoc = pip.document;

          // fundo transparente + o mapa preenche a janela inteira
          const style = pdoc.createElement("style");
          style.textContent =
            "html,body{margin:0;padding:0;width:100%;height:100%;" +
            "background:transparent!important;overflow:hidden}" +
            "#ovStage{position:absolute!important;left:0!important;top:0!important;" +
            "width:100%!important;height:100%!important;border-radius:0!important;" +
            "background:#0d0f14}";
          pdoc.head.appendChild(style);
          // copia os estilos do app para a janela flutuante
          document.querySelectorAll('link[rel="stylesheet"], style').forEach(n => {
            pdoc.head.appendChild(n.cloneNode(true));
          });
          pdoc.title = "Aniimo — mapa sobre o jogo";

          // move SÓ o mapa para a janela (toolbar/controles ficam na principal)
          pdoc.body.appendChild(this.stage);
          this._updateMarkerSize();

          this._onPipResize = () => this._updateMarkerSize();
          pip.addEventListener("resize", this._onPipResize);
          pip.addEventListener("pagehide", () => this._restoreStage());

          this._setFloatUI(true);
          this._setStatus("Janela aberta POR CIMA do jogo");
          this._showHint("✅ Janela do mapa aberta <b>por cima do jogo</b> — nunca fica atrás dele. " +
            "Arraste-a para onde quiser; o mapa e sua posição continuam atualizando sozinhos.");
          return true;
        } catch (e) {
          console.error("Document PiP falhou:", e);
          if (this._pipWin) {
            try { this._pipWin.close(); } catch (_) {}
            this._pipWin = null;
          }
          this._showHint("⚠️ A janela flutuante do navegador falhou (" +
            ((e && e.message) || e) + "). Abrindo uma janela separada como alternativa…");
        }
      } else {
        this._showHint("⚠️ Seu navegador não tem a janela flutuante (Document PiP). " +
          "Abrindo uma janela separada como alternativa — melhor experiência no Chrome/Edge.");
      }
      // fallback: janela separada comum — funciona em qualquer navegador
      return this._floatPopup();
    }

    /* fallback: janela separada comum (window.open) — funciona em QUALQUER
       navegador. Não fica sempre no topo (limitação do sistema), mas é uma
       janela própria que você arrasta sobre o jogo, com o mapa ao vivo. */
    _floatPopup() {
      try {
        const id = this.sanctum ? this.sanctum.id : "";
        const url = "overlay.html?float=1" + (id ? "&sanctum=" + id : "");
        const win = window.open(url, "aniimo-float", "popup=yes,width=680,height=720");
        if (!win) {
          this._setStatus("Popup bloqueado pelo navegador");
          this._showHint("⚠️ O navegador bloqueou a janela. Permita <b>pop-ups</b> deste site e clique de novo.");
          return false;
        }
        this._popupWin = win;
        this._setFloatUI(true);
        this._setStatus("Janela separada aberta");
        this._showHint("🗗 Janela separada aberta — <b>arraste-a sobre o jogo</b>. O mapa e sua posição " +
          "atualizam nela ao vivo. (No Chrome/Edge a opção flutuante fica sempre no topo; " +
          "esta aqui depende do foco da janela.)");
        return true;
      } catch (e) {
        console.error("window.open falhou:", e);
        this._setStatus("Não foi possível abrir a janela");
        this._showHint("⚠️ Não abriu a janela: " + ((e && e.message) || e));
        return false;
      }
    }

    /* alguma janela flutuante/separada está aberta? */
    _floatOpen() {
      return !!((this._pipWin && !this._pipWin.closed) ||
                (this._popupWin && !this._popupWin.closed));
    }

    /* usado pela janela SEPARADA (overlay.html?float=1): recebe o estado da
       janela principal (santuário, posição, opacidade, camadas) ao vivo */
    escutarFlutuante() {
      this._isPopup = true;
      // UM canal só por janela (o criado em _bind) — dois canais na mesma
      // janela fariam as mensagens ecoarem em loop infinito
      if (!this._bc) {
        try { this._bc = new BroadcastChannel("aniimo-overlay"); } catch (e) { return; }
      }
      const bc = this._bc;
      bc.onmessage = ev => {
        const m = ev.data || {};
        if (m.t === "open") {
          const list = (window.SANCTUMS_DATA && window.SANCTUMS_DATA.sanctums) || [];
          const s = list.find(x => x.id === m.id);
          if (s && (!this.sanctum || this.sanctum.id !== s.id)) this.open(s);
        } else if (m.t === "pos") {
          this.playerPos = (m.x == null) ? null : { x: m.x, y: m.y };
          this.playerHeading = (m.h == null) ? null : m.h;
          this._positionPlayer();
        } else if (m.t === "close") {
          this.entrarDetec();
        } else if (m.t === "opacity") {
          this.opacity = m.v;
          this.mapImg.style.opacity = m.v;
          const sl = this.root.querySelector("#ovOpacity");
          if (sl) {
            sl.value = Math.round(m.v * 100);
            this.root.querySelector("#ovOpacityVal").textContent = sl.value;
          }
        } else if (m.t === "layers") {
          this.layers = Object.assign({}, m.layers);
          this.root.querySelectorAll("#ovToggles button[data-layer]").forEach(b => {
            b.classList.toggle("off", !this.layers[b.dataset.layer]);
          });
          this._renderMarkers();
        }
      };
      // avisa a janela principal quando esta fecha
      const bye = () => { try { bc.postMessage({ t: "bye" }); } catch (e) {} };
      window.addEventListener("pagehide", bye);
      window.addEventListener("beforeunload", bye);
    }

    /* devolve o mapa para a janela principal quando a flutuante fecha */
    _restoreStage() {
      const pip = this._pipWin;
      this._pipWin = null;
      if (pip && this._onPipResize) {
        try { pip.removeEventListener("resize", this._onPipResize); } catch (e) {}
      }
      this._onPipResize = null;
      try {
        if (this.stage && this.root && this.stage.parentElement !== this.root) {
          this.root.insertBefore(this.stage, this.root.firstChild);
        }
      } catch (e) {}
      this._setFloatUI(false);
      this._centerStage();
      this._updateMarkerSize();
      this._positionPlayer();
      this._setStatus("Janela flutuante fechada");
    }

    _closeFloat() {
      if (this._popupWin) {
        try { this._popupWin.close(); } catch (e) {}
        this._popupWin = null;
      }
      const pip = this._pipWin;
      if (pip) {
        try { pip.close(); } catch (e) {}
      }
      if (this._pipWin || (this.stage && this.stage.parentElement !== this.root)) {
        this._restoreStage();
      } else if (this._overlayOnGame) {
        this._setFloatUI(false);
        this._setStatus("Janela flutuante fechada");
      }
    }

    _toggleFloat() {
      if (this._floatOpen()) this._closeFloat();
      else this._floatOnGame();
    }

    /* sincroniza checkbox + botão com o estado da janela flutuante */
    _setFloatUI(open) {
      this._overlayOnGame = !!open;
      const chk = this.root.querySelector("#ovOverlay");
      if (chk) chk.checked = !!open;
      const btn = this.root.querySelector("#ovFluxar");
      if (btn) btn.textContent = open ? "Fechar janela sobre o jogo" : "Flutuar sobre o jogo";
      const btn2 = this.root.querySelector("#ovFloatNow");
      if (btn2) btn2.textContent = open ? "✕ Fechar mapa flutuante" : "🗗 Mapa flutuante";
    }

    /* agenda no relógio da janela flutuante quando ela existe: janelas em
       segundo plano têm os timers reduzidos pelo navegador (1/min depois de
       ~5 min); a flutuante fica visível, então a detecção continua fluida
       enquanto você joga com a aba principal escondida. */
    _sched(fn, ms) {
      try {
        const v = (this._pipWin && !this._pipWin.closed) ? this._pipWin : window;
        return v.setTimeout(fn, ms);
      } catch (e) {
        return window.setTimeout(fn, ms);
      }
    }

    /* ---------------- arrasto ----------------
       Os listeners vivem na janela DONO do mapa — assim o arrasto funciona
       tanto na janela principal quanto na janela flutuante. */
    _drag(el) {
      el.addEventListener("mousedown", e => {
        if (e.target.closest(".marker") || e.target.closest(".pos-marker")) return;
        if (e.button !== 0) return;
        // guarda onde o mouse desceu p/ o clique pós-arrasto não valer como
        // "marcar posição" em _onStageClick
        this._downXY = { x: e.clientX, y: e.clientY };
        let view = window;
        try { view = el.ownerDocument.defaultView || window; } catch (err) {}
        let drag = { x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop };
        el.classList.add("dragging");
        const onMove = ev => {
          if (!drag) return;
          el.style.left = (drag.left + ev.clientX - drag.x) + "px";
          el.style.top = (drag.top + ev.clientY - drag.y) + "px";
        };
        const onUp = () => {
          drag = null;
          el.classList.remove("dragging");
          view.removeEventListener("mousemove", onMove);
          view.removeEventListener("mouseup", onUp);
        };
        view.addEventListener("mousemove", onMove);
        view.addEventListener("mouseup", onUp);
        e.preventDefault();
      });
    }
  }

  window.OverlayStage = OverlayStage;
})();
