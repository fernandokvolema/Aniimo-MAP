#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Localiza, na instalação do Aniimo, os arquivos que o overlay precisa:
- LuaCacheVer.txt (build)
- LuaScripts.xdf (tabelas -> pmdata.bin, onde estão as POSIÇÕES dos ícones)
- os bundles .uab que contêm a ARTE dos mapas e os ÍCONES

Procura por CONTEÚDO (tiles /MapRes/Texture/... e ícones Img_Map_Mark...),
não por nome fixo — assim funciona em qualquer build, mesmo que os bundles
tenham sido renomeados/reorganizados (ex.: mres_xgui_texture_* em vez de
mres_xgui_exall_*).

Também lê o conteúdo textual (TextAsset / json) dos bundles para encontrar
o índice de texturas e os nomes de ícone (Img_Map_Mark).

Uso:
    python locate_game_data.py "C:\...\Aniimo"
ou, se estiver na pasta do jogo:
    python locate_game_data.py

Requer: pip install UnityPy
"""
import os
import sys
import zipfile
import re

try:
    import UnityPy  # noqa
except ImportError:
    print("ERRO: UnityPy não instalado. Execute:")
    print("    python -m pip install UnityPy")
    sys.exit(1)

# padrões de conteúdo
MAP_TILE_RE = re.compile(r"/MapRes/Texture/\d+/UI_Img_Map_\d+_\d+_\d+\.png$")
MAP_LAYER_RE = re.compile(r"/MapRes/Texture/\d+_1/2/UI_Img_Map_Layer_")
MAP_NAME_RE = re.compile(r"UI_Img_Map_[A-Za-z0-9_]+", re.I)
MARK_NAME_RE = re.compile(r"Img_Map_Mark", re.I)


def find_aniimo_root(arg):
    if arg:
        return os.path.abspath(arg)
    if os.path.isfile(os.path.join(os.getcwd(), "Aniimo_Data", "cvs", "res", "lua", "LuaCacheVer.txt")):
        return os.getcwd()
    return None


def scan_bundle(path):
    """Abre um bundle .uab e conta/menciona texturas de mapa e ícones.
    Retorna dict com contadores e listas."""
    res = {"map_tex": 0, "icon_tex": 0, "map_names": set(),
           "icon_names": set(), "text_map": 0, "text_icon": 0, "texts": []}
    try:
        with open(path, "rb") as f:
            u = UnityPy.load(f)
            for p, obj in u.container.items():
                try:
                    tname = obj.type.name
                except Exception:
                    continue
                if tname == "Texture2D":
                    if MAP_TILE_RE.search(p) or MAP_LAYER_RE.search(p):
                        res["map_tex"] += 1
                        m = MAP_NAME_RE.search(p)
                        if m:
                            res["map_names"].add(m.group(0))
                    if MARK_NAME_RE.search(p):
                        res["icon_tex"] += 1
                        res["icon_names"].add(os.path.basename(p))
                elif tname == "TextAsset":
                    try:
                        data = obj.read()
                        if isinstance(data, bytes):
                            data = data.decode("utf-8", "replace")
                        if not isinstance(data, str):
                            continue
                    except Exception:
                        continue
                    res["texts"].append(p)
                    if MAP_NAME_RE.search(data):
                        res["text_map"] += 1
                        for mm in set(MAP_NAME_RE.findall(data)):
                            res["map_names"].add(mm)
                    if MARK_NAME_RE.search(data):
                        res["text_icon"] += 1
                        for mm in set(MARK_NAME_RE.findall(data)):
                            res["icon_names"].add(mm)
    except Exception as e:
        res["error"] = str(e)
    return res


def report(root):
    print("=" * 70)
    print("RAÍZ DO JOGO:", root)
    print("=" * 70)

    build_file = os.path.join(root, "Aniimo_Data", "cvs", "res", "lua", "LuaCacheVer.txt")
    if os.path.isfile(build_file):
        with open(build_file, encoding="ascii", errors="replace") as f:
            build = f.read().split(",")[0].strip().split(".")[-1]
        print(f"\n[OK] Build: {build}  (arquivo: {build_file})")
    else:
        print(f"\n[X] LuaCacheVer.txt não encontrado em:\n    {build_file}")

    xdf = os.path.join(root, "Aniimo_Data", "StreamingAssets", "cvs", "res", "lua", "LuaScripts.xdf")
    if os.path.isfile(xdf):
        try:
            with zipfile.ZipFile(xdf) as z:
                names = z.namelist()
            pm = [n for n in names if n.endswith("pmdata.bin")]
            print(f"[OK] LuaScripts.xdf encontrado: {xdf}")
            print(f"     {len(names)} arquivos internos; pmdata.bin: {pm if pm else 'NÃO ENCONTRADO'}")
        except Exception as e:
            print(f"[X] LuaScripts.xdf existe mas não abre: {e}")
    else:
        print(f"[X] LuaScripts.xdf não encontrado em:\n    {xdf}")

    uab_root = os.path.join(root, "Aniimo_Data", "StreamingAssets", "cvs", "res", "uab")
    map_bundles = []
    icon_bundles = []
    total = 0
    if os.path.isdir(uab_root):
        print(f"\n[..] Varrendo bundles .uab em:\n    {uab_root}")
        for dirpath, _dirs, files in os.walk(uab_root):
            for fn in files:
                if not fn.lower().endswith(".uab"):
                    continue
                p = os.path.join(dirpath, fn)
                total += 1
                r = scan_bundle(p)
                rel = os.path.relpath(p, uab_root)
                tag = []
                if r.get("map_tex"):
                    tag.append(f"mapas={r['map_tex']}")
                if r.get("icon_tex"):
                    tag.append(f"icones_img={r['icon_tex']}")
                if r.get("text_map"):
                    tag.append(f"idx_mapas={r['text_map']}")
                if r.get("text_icon"):
                    tag.append(f"idx_icones={r['text_icon']}")
                if tag:
                    print(f"    [+] {rel}  ({os.path.getsize(p)/1e6:.1f} MB)  " + "  ".join(tag))
                if r.get("map_tex") or r.get("text_map"):
                    map_bundles.append((rel, p, r))
                if r.get("icon_tex") or r.get("text_icon"):
                    icon_bundles.append((rel, p, r))
    else:
        print(f"[X] Pasta uab não encontrada:\n    {uab_root}")

    print("\n" + "=" * 70)
    print("RESULTADO")
    print("=" * 70)
    print(f"Bundles .uab varridos: {total}")
    print(f"\nBUNDLES DE MAPA (com tiles/índice de mapa): {len(map_bundles)}")
    for rel, _p, r in map_bundles:
        print(f"    {rel}  ({r.get('map_tex',0)} tiles, idx={r.get('text_map',0)})")
    print(f"\nBUNDLES DE ÍCONE (com Img_Map_Mark): {len(icon_bundles)}")
    for rel, _p, r in icon_bundles:
        print(f"    {rel}  ({r.get('icon_tex',0)} icones, idx={r.get('text_icon',0)})")

    if not map_bundles:
        print("\n>>> Nenhum bundle de mapa encontrado. Verifique a estrutura da pasta uab/win.")
    if not icon_bundles:
        print(">>> Nenhum bundle de ícone encontrado (pode estar no mesmo bundle do mapa).")

    print("\nCOPIE ESTES ARQUIVOS para o repositório (em game-data/, mantendo a estrutura):")
    print("  - Aniimo_Data/cvs/res/lua/LuaCacheVer.txt")
    print("  - Aniimo_Data/StreamingAssets/cvs/res/lua/LuaScripts.xdf")
    seen = set()
    for rel, p, r in map_bundles + icon_bundles:
        if rel not in seen:
            seen.add(rel)
            print(f"  - {rel}")


if __name__ == "__main__":
    root = find_aniimo_root(sys.argv[1] if len(sys.argv) > 1 else None)
    if not root:
        print("Informe o caminho da pasta do Aniimo:")
        print("    python locate_game_data.py \"C:\\...\\Aniimo\"")
        sys.exit(1)
    report(root)
