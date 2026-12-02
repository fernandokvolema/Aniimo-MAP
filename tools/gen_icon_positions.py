#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gera js/icon-positions.js — coordenadas EXATAS dos ícones (em %)
a partir de data/icon-positions.json (extraído do pmdata.bin do jogo).

Mapeamento de tipo -> camada de ícone:
  spawn   -> porta_principal  (portal de entrada)
  door    -> porta_secundaria  (portal de saída)
  egg     -> ovo               (ninho de ovo)
  key     -> chave             (sala trancada / chave)
  reward  -> bau               (sala de recompensa = baú)
  unique  -> boss              (sala única / elite)
"""
import json
import os

ART = 2048.0   # o mapa do jogo tem 2048 x 2048 px de arte

KIND_TO_LAYER = {
    "spawn": "porta_principal",
    "door": "porta_secundaria",
    "egg": "ovo",
    "key": "chave",
    "reward": "bau",
    "unique": "boss",
}

base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(base, "data", "icon-positions.json"), encoding="utf-8") as f:
    data = json.load(f)

out = {"build": data["build"], "source": data["source"], "artSize": ART, "sanctums": {}}
for sid, s in data["sanctums"].items():
    markers = {}
    for kind, arr in s["markers"].items():
        layer = KIND_TO_LAYER.get(kind)
        if not layer:
            continue
        markers[layer] = [{
            "x": round(m["x"] / ART * 100, 2),
            "y": round(m["y"] / ART * 100, 2),
            "floor": m["floor"],
        } for m in arr]
    out["sanctums"][sid] = {
        "sceneId": s["sceneId"],
        "difficulty": s["difficulty"],
        "level": s["level"],
        "counts": s["counts"],
        "markers": markers,
    }

js = "/* ============================================================\n   Posições EXATAS dos ícones — extraídas do pmdata.bin do jogo\n   Build %s · espaço de arte 2048x2048 (coordenadas em %%)\n   Geradas automaticamente por tools/gen_icon_positions.py\n   ============================================================ */\nwindow.ANIIMO_ICON_POSITIONS = %s;\n" % (
    data["build"], json.dumps(out, ensure_ascii=False, indent=2))

out_path = os.path.join(base, "js", "icon-positions.js")
with open(out_path, "w", encoding="utf-8") as f:
    f.write(js)
print("Gravou", out_path)
print("Sanctums:", len(out["sanctums"]))
