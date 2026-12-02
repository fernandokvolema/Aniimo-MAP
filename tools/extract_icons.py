#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Extrai as coordenadas EXATAS dos ícones (portal, ovo, chave, baú, chefe)
de cada sanctum do Egg Heist, a partir do pmdata.bin do jogo.

Uso:
    .venv-tools/bin/python tools/extract_icons.py

Lê:  game-data/Aniimo_Data/pmdata.bin
Grava: data/icon-positions.json
"""
import json
import math
import os
import sys

sys.path.insert(0, "/tmp")
from pmdata_reader import PmData

MODE = 3005
LIBRARY = 10000
TEAM_LEVELS = (3, 4, 5, 6)          # Normal, Hard, Nightmare, Chaos
LEVEL_NAMES = {3: "normal", 4: "dificuldade", 5: "iniciante", 6: "caos"}
SPAWN_PORTAL = "入口传送门"
DOOR_PORTAL = "地宫传送门"
SANDBOX_EGG_NEST = 4
MARK_SPAWN, MARK_DOOR, MARK_EGG = {1009}, {1008}, {1014}
MARK_KEY = {1996, 1997, 1998, 1999}   # este build usa 1999 (em vez de 1011)
FLOOR_MARGIN = 0.5
UPPER_DRAWN = 0.005


def _get(table, key):
    return table.get(key, table.get(str(key)))


def floor_of(height, starts):
    return 2 if any(height >= s - FLOOR_MARGIN for s in starts) else 1


class Heist:
    def __init__(self, pm):
        self.pm = pm
        self.scene = pm.module("scene_data")
        self.born = _get(pm.module("rob_egg_born_data"), MODE)
        self.sandboxes = pm.module(f"Scene.{LIBRARY}.scene_sandbox_data")
        self._rooms, self._marks, self._spawners, self._boxes = {}, None, None, None

    def pool(self, hard_lv):
        seen = []
        for sid in self.born["DungeonList"][hard_lv - 1]:
            if sid not in seen:
                seen.append(sid)
        return seen

    def rooms(self, sid):
        if sid not in self._rooms:
            r = self.pm.module(f"Scene.{sid}.scene_room_data")
            self._rooms[sid] = list(r.values()) if isinstance(r, dict) else r
        return self._rooms[sid]

    def world_to_art(self, sid, wx, wz):
        s = _get(self.scene, sid)
        (ax, ay), (bx, by) = s["MapAPosition"], s["MapBPosition"]
        (pax, paz), (pbx, pbz) = s["PointAPositon"], s["PointBPosition"]
        kx, ky = (bx - ax) / (pbx - pax), (by - ay) / (pbz - paz)
        return ax + (wx - pax) * kx, -(ay + (wz - paz) * ky)

    def _mark_rows(self, sb_id):
        if self._marks is None:
            self._marks = {}
            for k, p in self.pm.module(f"Scene.{LIBRARY}.scene_mark_point_data").items():
                self._marks.setdefault(int(p.get("sandboxId") or 0), []).append(
                    (int(k), p["markConfigId"], p["markPosition"]))
        return self._marks.get(int(sb_id), [])

    def _mark_of(self, sb_id, kinds):
        for _mid, cid, pos in self._mark_rows(sb_id):
            if cid in kinds:
                return pos
        return None

    def _at_mark(self, sb_id, kinds, fallback):
        pos = self._mark_of(sb_id, kinds)
        return fallback if pos is None else pos

    def _layer_boxes(self):
        if self._boxes is None:
            areas = self.pm.module(f"Scene.{LIBRARY}.scene_area_data")
            self._boxes = {int(k): (v.get("position"), v.get("scale") or v.get("size") or 0)
                           for k, v in areas.items()} if isinstance(areas, dict) else {}
        return self._boxes

    @staticmethod
    def _room_to_world(room, local):
        a = math.radians(room.get("yaw", 0))
        x, z = local[0], local[2]
        return (x * math.cos(a) + z * math.sin(a) + room["position"][0],
                -x * math.sin(a) + z * math.cos(a) + room["position"][2])

    def markers(self, sid, hard_lv):
        out = []
        boxes = self._layer_boxes()
        for room in self.rooms(sid):
            starts = [boxes[int(i)][1] for i in room.get("sandboxIds", []) if int(i) in boxes]
            found = []
            for sb_id in room.get("sandboxIds", []):
                sb = _get(self.sandboxes, sb_id) or {}
                name, pos = sb.get("name", ""), sb.get("position", [0, 0, 0])
                if SPAWN_PORTAL in name:
                    found.append(("spawn", self._at_mark(sb_id, MARK_SPAWN, pos), None))
                elif DOOR_PORTAL in name:
                    found.append(("door", self._at_mark(sb_id, MARK_DOOR, pos), None))
                elif sb.get("sandBoxConfigType") == SANDBOX_EGG_NEST and sb.get("sandBoxLevel") == hard_lv:
                    if not any(k == "egg" for k, _, _ in found):
                        found.append(("egg", self._at_mark(sb_id, MARK_EGG, pos), None))
                elif (key := self._mark_of(sb_id, MARK_KEY)) is not None:
                    found.append(("key", key, None))
            if room["roomType"] == 5:
                found.append(("reward", [0, 0, 0], None))
            if "Uniq" in room["resId"]:
                found.append(("unique", [0, 0, 0], None))
            for kind, pos, chance in found:
                wx, wz = self._room_to_world(room, pos)
                ax, ay = self.world_to_art(sid, wx, wz)
                out.append({
                    "kind": kind,
                    "x": round(ax, 1),
                    "y": round(ay, 1),
                    "room": room["id"],
                    "prefab": room["resId"][1:-7],
                    "floor": floor_of(pos[1], starts),
                    "chance": chance,
                })
        return out

    def levels_of(self, sid):
        return [lv for lv in TEAM_LEVELS if sid in self.pool(lv)]


def main():
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    pm_path = os.path.join(base, "game-data", "Aniimo_Data", "pmdata.bin")
    sanctums_path = os.path.join(base, "data", "sanctums.json")

    pm = PmData(pm_path)
    heist = Heist(pm)

    with open(sanctums_path, encoding="utf-8") as f:
        sanctums_data = json.load(f)

    result = {"build": "3174029", "source": "pmdata.bin (build 3174029)", "sanctums": {}}

    for s in sanctums_data["sanctums"]:
        sid = s["sceneId"]
        sid_str = str(sid)
        if sid_str not in heist.scene and sid not in heist.scene:
            continue
        # dificuldade primária do sanctum (da galeria)
        diff_map = {"caos": 6, "dificuldade": 6, "iniciante": 5, "nao_usado": 3}
        hard_lv = diff_map.get(s["difficulty"], 6)
        # se o sanctum não pertence a essa dificuldade, pega a primeira disponível
        if sid not in heist.pool(hard_lv):
            avail = heist.levels_of(sid)
            if avail:
                hard_lv = avail[0]
            else:
                hard_lv = 6

        markers = heist.markers(sid, hard_lv)
        # resume por tipo
        by_kind = {}
        for m in markers:
            by_kind.setdefault(m["kind"], []).append({"x": m["x"], "y": m["y"], "floor": m["floor"]})

        result["sanctums"][str(s["id"])] = {
            "sceneId": sid,
            "difficulty": s["difficulty"],
            "level": LEVEL_NAMES.get(hard_lv, str(hard_lv)),
            "counts": {k: len(v) for k, v in by_kind.items()},
            "markers": by_kind,
        }
        print(f"Santuário {s['id']:>3} (scene {sid}) - {LEVEL_NAMES.get(hard_lv, hard_lv):<10} - "
              f"spawn={len(by_kind.get('spawn',[]))} porta={len(by_kind.get('door',[]))} "
              f"ovo={len(by_kind.get('egg',[]))} chave={len(by_kind.get('key',[]))} "
              f"reward={len(by_kind.get('reward',[]))} unique={len(by_kind.get('unique',[]))}")

    out_path = os.path.join(base, "data", "icon-positions.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    print(f"\nGravou {out_path}")


if __name__ == "__main__":
    main()
