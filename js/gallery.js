/* ============================================================
   Aniimo-MAP — Galeria de Santuários + abertura do overlay
   ============================================================ */
(function () {
  "use strict";

  const data = (window.SANCTUMS_DATA && window.SANCTUMS_DATA.sanctums) || [];
  const grid = document.getElementById("grid");
  const empty = document.getElementById("empty");
  const root = document.getElementById("stage-root");

  const state = { difficulty: "", search: "", stage: null };

  function tierLabel(d) {
    return (window.DIFF_LABEL && window.DIFF_LABEL[d]) || d;
  }

  function match(s) {
    if (state.difficulty && s.difficulty !== state.difficulty) return false;
    if (state.search) {
      const q = state.search.toLowerCase();
      const hay = [
        s.id, s.sceneId, s.title, s.map, s.url,
        String(s.id), String(s.sceneId),
      ].join(" ").toLowerCase();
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
      const img = document.createElement("img");
      img.src = s.url;
      img.alt = s.title;
      img.loading = "lazy";
      img.addEventListener("error", () => { img.style.opacity = "0.25"; });
      thumb.appendChild(img);

      const tier = document.createElement("span");
      tier.className = "tier " + s.difficulty;
      tier.textContent = tierLabel(s.difficulty);
      thumb.appendChild(tier);

      const body = document.createElement("div");
      body.className = "card-body";
      body.innerHTML =
        "<h3></h3>" +
        '<div class="meta"><span>ID da Cena ' + s.sceneId + "</span><span>" + s.map + "</span></div>" +
        '<div class="actions"></div>';
      body.querySelector("h3").textContent = s.title;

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
      body.querySelector(".actions").appendChild(openBtn);
      body.querySelector(".actions").appendChild(winBtn);

      card.appendChild(thumb);
      card.appendChild(body);
      grid.appendChild(card);
    });
  }

  function openOverlay(s) {
    if (state.stage) state.stage.close();
    state.stage = new window.OverlayStage(root, s, {
      standalone: false,
      onClose: function () { state.stage = null; },
    });
  }

  // Filtros
  document.getElementById("f-difficulty").addEventListener("change", (e) => {
    state.difficulty = e.target.value;
    render();
  });
  document.getElementById("f-search").addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    render();
  });
  document.getElementById("btn-reset").addEventListener("click", () => {
    state.difficulty = "";
    state.search = "";
    document.getElementById("f-difficulty").value = "";
    document.getElementById("f-search").value = "";
    render();
  });

  render();
})();
