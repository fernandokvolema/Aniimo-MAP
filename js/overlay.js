/* ============================================================
   Aniimo-MAP — Stage de overlay (mapa translúcido sobre o jogo)
   Funções: arrasto, redimensionamento, opacidade, zoom, rotação,
   controles ocultos, flutuar via Document Picture-in-Picture.
   ============================================================ */
(function () {
  "use strict";

  const DIFF_LABEL = {
    iniciante: "Iniciante",
    dificuldade: "Difícil",
    caos: "Pesadelo/Caos",
    nao_usado: "Não usado",
  };

  function el(tag, cls, attrs) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  class OverlayStage {
    /**
     * @param {HTMLElement} root elemento onde o stage será montado
     * @param {object} sanctum { id, title, difficulty, url }
     * @param {object} opts { standalone, onClose }
     */
    constructor(root, sanctum, opts) {
      opts = opts || {};
      this.root = root;
      this.sanctum = sanctum;
      this.standalone = !!opts.standalone;
      this.onClose = opts.onClose || function () {};
      this.open = false;

      // estado visual
      this.opacity = parseFloat(localStorage.getItem("aniimo-overlay-opacity")) || 0.55;
      this.zoom = parseFloat(localStorage.getItem("aniimo-overlay-zoom")) || 1;
      this.rotation = parseInt(localStorage.getItem("aniimo-overlay-rot"), 10) || 0;
      this.x = null;
      this.y = null;
      this.w = null;
      this.h = null;
      this.controlsHidden = false;

      this._build();
      this._bindPointer();
      this._bindKeys();
    }

    _build() {
      this.root.innerHTML = "";
      this.root.classList.add("open");
      if (this.standalone) document.body.classList.add("standalone");

      // fundo (só na página de galeria; no standalone é transparente)
      if (!this.standalone) {
        this.backdrop = el("div", "stage-backdrop");
        this.root.appendChild(this.backdrop);
      }

      this.stage = el("div", "stage");
      this.root.appendChild(this.stage);

      this.canvas = el("div", "stage-canvas");
      this.img = el("img");
      this.img.alt = this.sanctum.title;
      this.img.draggable = false;
      this.img.addEventListener("error", () => this._showNotice("Mapa não encontrado. Verifique a URL no arquivo js/sanctums.js", true));
      this.img.addEventListener("load", () => this._applyTransform());
      this.canvas.appendChild(this.img);
      this.stage.appendChild(this.canvas);

      // barra de controles (também é o cabo de arrasto)
      this.controls = el("div", "stage-controls");
      this.controls.innerHTML =
        '<span class="title"></span>' +
        '<span class="grp"><label>Opacidade</label><input type="range" min="0.05" max="1" step="0.01"></span>' +
        '<span class="grp"><label>Zoom</label><input type="range" min="0.3" max="4" step="0.05"></span>' +
        '<span class="grp"><label>Rotação</label><input type="range" min="0" max="360" step="15"></span>' +
        '<span class="spacer"></span>' +
        '<span class="grp"><button class="icon" data-act="rot-l" title="Girar 90° (←)">⟲</button>' +
        '<button class="icon" data-act="rot-r" title="Girar 90° (→)">↻</button>' +
        '<button class="icon" data-act="toggle" title="Ocultar controles (H)">☰</button>' +
        '<button data-act="close" title="Fechar (Esc)">Fechar</button></span>';
      this.controls.querySelector(".title").textContent = this.sanctum.title;
      this.stage.appendChild(this.controls);

      // faixa invisível para arrastar quando a barra está escondida
      this.dragStrip = el("div", "stage-drag-strip");
      this.stage.appendChild(this.dragStrip);

      this.resizeHandle = el("div", "stage-resize");
      this.stage.appendChild(this.resizeHandle);

      // botões extras (flutuar / nova janela) — só no standalone
      if (this.standalone) {
        const bar = el("div", "stage-bar");
        bar.style.cssText = "position:fixed;top:8px;left:8px;z-index:10;display:flex;gap:8px;";
        const floatBtn = el("button", "primary", { title: "Mover a janela para cima do jogo (Chrome/Edge)" });
        floatBtn.textContent = "⤢ Flutuar sobre o jogo";
        floatBtn.addEventListener("click", () => this._float());
        const newWinBtn = el("button", { title: "Abrir em uma janela grande (segundo monitor)" });
        newWinBtn.textContent = "⧉ Janela grande";
        newWinBtn.addEventListener("click", () => {
          window.open(window.location.href.split("#")[0] + "?sanctum=" + this.sanctum.id, "aniimo-overlay-" + this.sanctum.id);
        });
        bar.appendChild(floatBtn);
        bar.appendChild(newWinBtn);
        this.root.appendChild(bar);
        this.floatBtn = floatBtn;
      }

      // controles de entrada
      const opacityInput = this.controls.querySelector('input[type="range"]');
      const zoomInput = this.controls.querySelectorAll('input[type="range"]')[1];
      const rotInput = this.controls.querySelectorAll('input[type="range"]')[2];

      opacityInput.value = this.opacity;
      opacityInput.addEventListener("input", (e) => {
        this.opacity = parseFloat(e.target.value);
        localStorage.setItem("aniimo-overlay-opacity", this.opacity);
        this._applyTransform();
      });

      zoomInput.value = this.zoom;
      zoomInput.addEventListener("input", (e) => {
        this.zoom = parseFloat(e.target.value);
        localStorage.setItem("aniimo-overlay-zoom", this.zoom);
        this._applyTransform();
      });

      rotInput.value = this.rotation;
      rotInput.addEventListener("input", (e) => {
        this.rotation = parseInt(e.target.value, 10);
        localStorage.setItem("aniimo-overlay-rot", this.rotation);
        this._applyTransform();
      });

      this.controls.querySelectorAll("button[data-act]").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const act = b.getAttribute("data-act");
          if (act === "rot-l") this.rotation = (this.rotation - 90 + 360) % 360;
          if (act === "rot-r") this.rotation = (this.rotation + 90) % 360;
          if (act === "rot-l" || act === "rot-r") {
            rotInput.value = this.rotation;
            localStorage.setItem("aniimo-overlay-rot", this.rotation);
            this._applyTransform();
          }
          if (act === "toggle") this._toggleControls();
          if (act === "close") this.close();
        });
      });

      // carrega o mapa
      this.img.src = this.sanctum.url;

      // tamanho inicial
      const rect = this.root.getBoundingClientRect();
      this._initSize(rect.width || window.innerWidth, rect.height || window.innerHeight);
      this.open = true;
    }

    _initSize(availW, availH) {
      const maxW = Math.min(availW * 0.8, 900);
      const maxH = Math.min(availH * 0.8, 720);
      this.w = maxW;
      this.h = maxH;
      this.x = (availW - maxW) / 2;
      this.y = (availH - maxH) / 2;
      this._position();
    }

    _position() {
      const s = this.stage.style;
      s.left = this.x + "px";
      s.top = this.y + "px";
      s.width = this.w + "px";
      s.height = this.h + "px";
    }

    _applyTransform() {
      this.canvas.style.opacity = this.opacity;
      this.canvas.style.transform =
        "rotate(" + this.rotation + "deg) scale(" + this.zoom + ")";
    }

    _bindPointer() {
      let mode = null, startX = 0, startY = 0, startLeft = 0, startTop = 0, startW = 0, startH = 0;
      const onDown = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const target = e.target;
        if (target.closest(".stage-resize")) {
          mode = "resize";
        } else if (target.closest(".stage-controls") || target.closest(".stage-drag-strip") || target.closest(".stage")) {
          mode = "move";
        } else {
          return;
        }
        const p = e.touches ? e.touches[0] : e;
        startX = p.clientX;
        startY = p.clientY;
        startLeft = this.x;
        startTop = this.y;
        startW = this.w;
        startH = this.h;
        this._hideNotice();
        e.preventDefault();
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      };
      const onMove = (e) => {
        if (!mode) return;
        const p = e.touches ? e.touches[0] : e;
        const dx = p.clientX - startX;
        const dy = p.clientY - startY;
        if (mode === "move") {
          this.x = clamp(startLeft + dx, -this.w + 80, window.innerWidth - 80);
          this.y = clamp(startTop + dy, 0, window.innerHeight - 60);
          this._position();
        } else if (mode === "resize") {
          this.w = clamp(startW + dx, 220, window.innerWidth);
          this.h = clamp(startH + dy, 220, window.innerHeight);
          this._position();
        }
      };
      const onUp = () => {
        mode = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      this.stage.addEventListener("pointerdown", onDown);
    }

    _bindKeys() {
      this._keyHandler = (e) => {
        if (e.key === "Escape") { this.close(); }
        else if (e.key === "h" || e.key === "H") { this._toggleControls(); }
        else if (e.key === "+" || e.key === "=") {
          this.zoom = clamp(this.zoom + 0.1, 0.3, 4);
          this._syncZoom(); this._applyTransform();
        } else if (e.key === "-" || e.key === "_") {
          this.zoom = clamp(this.zoom - 0.1, 0.3, 4);
          this._syncZoom(); this._applyTransform();
        } else if (e.key === "ArrowLeft") {
          this.rotation = (this.rotation - 15 + 360) % 360;
          this._syncRot(); this._applyTransform();
        } else if (e.key === "ArrowRight") {
          this.rotation = (this.rotation + 15) % 360;
          this._syncRot(); this._applyTransform();
        }
      };
      window.addEventListener("keydown", this._keyHandler);
    }

    _syncZoom() {
      const inputs = this.controls.querySelectorAll('input[type="range"]');
      inputs[1].value = this.zoom;
      localStorage.setItem("aniimo-overlay-zoom", this.zoom);
    }
    _syncRot() {
      const inputs = this.controls.querySelectorAll('input[type="range"]');
      inputs[2].value = this.rotation;
      localStorage.setItem("aniimo-overlay-rot", this.rotation);
    }

    _toggleControls() {
      this.controlsHidden = !this.controlsHidden;
      this.controls.classList.toggle("hidden", this.controlsHidden);
    }

    _showNotice(text, warn) {
      this._hideNotice();
      const n = el("div", "stage-notice" + (warn ? " warn" : ""));
      n.textContent = text;
      this.root.appendChild(n);
      this._noticeEl = n;
      setTimeout(() => this._hideNotice(), 4000);
    }
    _hideNotice() {
      if (this._noticeEl && this._noticeEl.parentNode) this._noticeEl.parentNode.removeChild(this._noticeEl);
    }

    /** Flutuar a página inteira sobre o jogo via Document Picture-in-Picture. */
    async _float() {
      if (!("documentPictureInPicture" in window)) {
        this._showNotice("Document PiP não está disponível. Use o Chrome ou Edge no PC, ou abra em uma janela grande.", true);
        return;
      }
      try {
        const pip = await documentPictureInPicture.requestWindow({
          width: Math.round(this.w),
          height: Math.round(this.h),
        });
        pip.document.title = "Aniimo-MAP — " + this.sanctum.title;
        // ajusta o stage para o tamanho da janela PiP
        const fit = () => {
          this.w = pip.innerWidth;
          this.h = pip.innerHeight;
          this.x = 0;
          this.y = 0;
          this._position();
        };
        pip.addEventListener("resize", fit);
        fit();
        // fechar o PiP fecha a janela
        pip.addEventListener("pagehide", () => {
          this._showNotice("A janela flutuante foi fechada. Reabra o overlay para usar de novo.");
        });
      } catch (err) {
        this._showNotice("Não foi possível abrir a janela flutuante: " + (err && err.message ? err.message : err), true);
      }
    }

    close() {
      if (!this.open) return;
      this.open = false;
      window.removeEventListener("keydown", this._keyHandler);
      this.root.classList.remove("open");
      this.root.innerHTML = "";
      document.body.classList.remove("standalone");
      this.onClose();
    }
  }

  // Expor para as páginas
  window.OverlayStage = OverlayStage;
  window.DIFF_LABEL = DIFF_LABEL;
})();
