/* ============================================================
   Ícones dos marcadores do Roubo dos Ovos.
   Todos são assets públicos servidos por aniimo.kr.
   Chave = tipo de marcador usado pelo overlay.
   ============================================================ */
window.ANIIMO_ICONS = {
  bau: {
    label: "Baú",
    img: "https://aniimo.kr/map/icons/UI_Icon_MarkPoint_TreasureChest.webp"
  },
  ovo: {
    label: "Ovo / Ninho",
    img: "https://aniimo.kr/map/icons/palace_egg_nest.webp"
  },
  chave: {
    label: "Chave (sala trancada)",
    img: "https://aniimo.kr/map/icons/palace_key_gold.webp"
  },
  porta_principal: {
    label: "Porta principal",
    img: "https://aniimo.kr/map/icons/palace_main_entrance.webp"
  },
  porta_secundaria: {
    label: "Porta secundária",
    img: "https://aniimo.kr/map/icons/palace_side_entrance.webp"
  },
  desafio: {
    label: "Sala de desafio",
    img: "https://aniimo.kr/map/icons/palace_limit_time_challenge.webp"
  },
  boss: {
    label: "Boss / Élite",
    img: "https://aniimo.kr/images/pet_head/UI_PetHead_10012.webp?v=2"
  }
};

/* Camada → cor do mapa (dificuldade).
   dourado = Caos/Pesadelo · roxo = Difícil · azul = Iniciante · nao = Não usado */
window.ANIIMO_TIERS = {
  caos:       { label: "Dourado",  badge: "dourado" },
  dificuldade:{ label: "Roxo",     badge: "roxo"   },
  iniciante:  { label: "Azul",     badge: "azul"   },
  nao_usado:  { label: "Não usado", badge: "nao"    }
};
