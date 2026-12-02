/* ============================================================
   Aniimo Egg Heist Map — Galeria + abertura do overlay
   ============================================================ */
(function () {
  "use strict";

  const data = (window.SANCTUMS_DATA && window.SANCTUMS_DATA.sanctums) || [];
  const TIERS = window.ANIIMO_TIERS || {};
  const grid = document.getElementById("grid");
  const empty = document.getElementById("empty");
  const root = document.getElementById("stage-root");

  const state = {
    tier: "",
    search: "",
    mark: "",
    stage: null
  };

  function tierBadge(d) {
    const t = TIERS[d];
    return t ? t.badge : "nao";
  }
  function tierLabel(d) {
    const t = TIERS[d];
    return t ? t.label : d;
  }

  function match(s) {
    if (state.tier && s.difficulty !== state.tier) return false;
    if (state.search) {
      const q = state.search.toLowerCase();
      const hay = [s.id, s.sceneId, s.title, s.map, s.url].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function render() {
    grid.innerHTML = "";
    const list = data.filter(match);
    empty.hidden = list.length > 0;

    list.forEach((s) => {
      const card = document.createElement("div");
      card.className = "card";

      const thumb = document.createElement("div");
      thumb.className = "card-thumb";
      thumb.style.cssText = "position:relative;width:100%;aspect-ratio:1;background:#0b0d13;border-radius:8px;overflow:hidden";
      const img = document.createElement("img");
      img.src = s.url;
      img.alt = s.title;
      img.loading = "lazy";
      img.style.cssText = "width:100%;height:100%;object-fit:contain;display:block";
      img.addEventListener("error", () => { img.style.opacity = "0.25"; });
      thumb.appendChild(img);

      const badge = document.createElement("span");
      badge.className = "badge " + tierBadge(s.difficulty);
      badge.textContent = tierLabel(s.difficulty);
      badge.style.cssText = "position:absolute;top:6px;left:6px";
      thumb.appendChild(badge);

      const body = document.createElement("div");
      body.className = "meta";
      body.innerHTML =
        '<div class="title"></div>' +
        '<div class="row">Cena ' + s.sceneId + " · " + s.map + "</div>";
      body.querySelector(".title").textContent = s.title;

      const actions = document.createElement("div");
      actions.className = "actions";

      const openBtn = document.createElement("button");
      openBtn.className = "primary";
      openBtn.textContent = "🗺️ Abrir overlay";
      openBtn.addEventListener("click", () => openOverlay(s));

      const winBtn = document.createElement("button");
      winBtn.textContent = "⧉ Janela";
      winBtn.title = "Abrir em uma janela grande (segundo monitor)";
      winBtn.addEventListener("click", () => {
        window.open("overlay.html?sanctum=" + s.id, "aniimo-overlay-" + s.id);
      });

      actions.appendChild(openBtn);
      actions.appendChild(winBtn);
      body.appendChild(actions);

      card.appendChild(thumb);
      card.appendChild(body);
      grid.appendChild(card);
    });
  }

  function openOverlay(s) {
    if (state.stage) state.stage.close();
    state.stage = new window.OverlayStage(root);
    state.stage.open(s);
  }

  // Porta de entrada principal: detectar automaticamente, sem escolher mapa.
  function detectOverlay() {
    if (state.stage) state.stage.close();
    state.stage = new window.OverlayStage(root);
    state.stage.entrarDetec();
  }

  // Botão principal: detectação automática (sem precisar escolher um mapa)
  const detectBtn = document.getElementById("btn-detect");
  if (detectBtn) detectBtn.addEventListener("click", detectOverlay);

  // Filtros
  document.getElementById("f-tier").addEventListener("change", (e) => {
    state.tier = e.target.value;
    render();
  });
  document.getElementById("f-search").addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    render();
  });
  document.getElementById("btn-reset").addEventListener("click", () => {
    state.tier = "";
    state.search = "";
    document.getElementById("f-tier").value = "";
    document.getElementById("f-search").value = "";
    render();
  });

  render();

  // pré-carrega os32 mapas em segundo plano (3 em paralelo, Cache Storage):
  // quando o usuário clicar em "Detectar", o reconhecimento já é rápido.
  if (window.ANIIMO_MATCH && window.ANIIMO_MATCH.preload && data.length) {
    window.ANIIMO_MATCH.preload(data, null);
  }
})();
