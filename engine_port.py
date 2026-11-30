#!/usr/bin/env python3
import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).parent
ASSETS_DIR = (BASE_DIR / "xeno_port") if (BASE_DIR / "xeno_port").is_dir() else BASE_DIR
AST_DETECT_SCRIPT = ASSETS_DIR / "ast_detect.mjs"

MOD_START_MARKER = "/* __XENO_MOD_START__ */"
MOD_END_MARKER = "/* __XENO_MOD_END__ */"
PRE_ADBLOCK_START_MARKER = "/* __XENO_PRE_ADBLOCK_START__ */"
PRE_ADBLOCK_END_MARKER = "/* __XENO_PRE_ADBLOCK_END__ */"
XENO_MOD_VERSION = os.environ.get("XENO_MOD_VERSION", "8.2").strip() or "8.2"
XENO_BUILD_TAG = f"XENO_{XENO_MOD_VERSION.replace('.', '_')}_LATEST"

XENO_MENU_LOGO_URI = "data:image/png;base64," + base64.b64encode(
    (ASSETS_DIR / "menu_logo.png").read_bytes()
).decode("ascii")
_XENO_ADBLOCK_PREINIT_JS = (ASSETS_DIR / "pre_adblock.js").read_text(encoding="utf-8")
_XENO_GUI_CSS = (ASSETS_DIR / "gui.css").read_text(encoding="utf-8")
_XENO_GUI_HTML = (ASSETS_DIR / "gui.html").read_text(encoding="utf-8")
XENO_MOD_BODY = (ASSETS_DIR / "mod_body.js").read_text(encoding="utf-8")

_REGEX_PREFIX_WORDS = frozenset({
    "return", "throw", "case", "delete", "void", "typeof", "instanceof",
    "in", "of", "new", "await", "yield", "else", "do",
})
_REGEX_PREFIX_CHARS = frozenset("([{,;:=?!&|^~+-*/%<>")

def _skip_js_regex(text: str, slash_idx: int, n: int) -> int:

    j = slash_idx + 1
    in_class = False
    while j < n:
        c = text[j]
        if c == "\\":
            j += 2
            continue
        if in_class:
            if c == "]":
                in_class = False
            j += 1
            continue
        if c == "[":
            in_class = True
        elif c == "/":
            j += 1
            while j < n and text[j].isalpha():
                j += 1
            return j
        elif c in ("\n", "\r"):
            break
        j += 1
    return slash_idx + 1

def _extract_braced_block(text: str, open_idx: int) -> str:

    if open_idx < 0 or open_idx >= len(text) or text[open_idx] != "{":
        return ""
    n = len(text)
    depth = 0
    template_expr_depths: list[int] = []
    in_template = False
    i = open_idx
    prev_can_be_regex = True

    while i < n:
        ch = text[i]
        if in_template:
            if ch == "\\":
                i += 2
                continue
            if ch == "`":
                in_template = False
                prev_can_be_regex = False
                i += 1
                continue
            if ch == "$" and i + 1 < n and text[i + 1] == "{":
                in_template = False
                depth += 1
                template_expr_depths.append(depth)
                prev_can_be_regex = True
                i += 2
                continue
            i += 1
            continue
        if ch.isspace():
            i += 1
            continue
        if ch in ('"', "'"):
            q = ch
            i += 1
            while i < n:
                c = text[i]
                if c == "\\":
                    i += 2
                elif c == q:
                    i += 1
                    break
                else:
                    i += 1
            prev_can_be_regex = False
            continue
        if ch == "`":
            in_template = True
            i += 1
            continue
        if ch == "/":
            nxt = text[i + 1] if i + 1 < n else ""
            if nxt == "/":
                nl = text.find("\n", i + 2)
                i = n if nl == -1 else nl + 1
                continue
            if nxt == "*":
                end_c = text.find("*/", i + 2)
                i = n if end_c == -1 else end_c + 2
                continue
            if prev_can_be_regex:
                i = _skip_js_regex(text, i, n)
                prev_can_be_regex = False
                continue
            prev_can_be_regex = True
            i += 1
            continue
        if ch == "{":
            depth += 1
            prev_can_be_regex = True
            i += 1
            continue
        if ch == "}":
            if template_expr_depths and depth == template_expr_depths[-1]:
                template_expr_depths.pop()
                depth -= 1
                in_template = True
                i += 1
                continue
            depth -= 1
            if depth == 0:
                return text[open_idx : i + 1]
            prev_can_be_regex = False
            i += 1
            continue
        if ch.isalpha() or ch in ("_", "$"):
            start = i
            i += 1
            while i < n and (text[i].isalnum() or text[i] in ("_", "$")):
                i += 1
            prev_can_be_regex = text[start:i] in _REGEX_PREFIX_WORDS
            continue
        if ch.isdigit():
            i += 1
            while i < n and (text[i].isalnum() or text[i] in (".", "_")):
                i += 1
            prev_can_be_regex = False
            continue
        if ch in (")", "]"):
            prev_can_be_regex = False
            i += 1
            continue
        if ch in ("+", "-") and i + 1 < n and text[i + 1] == ch:
            prev_can_be_regex = False
            i += 2
            continue
        prev_can_be_regex = ch in _REGEX_PREFIX_CHARS
        i += 1
    return ""

def _detect_symbols_via_node_ast(src: str, extra_chunks: list[Path | str] | None = None) -> dict | None:
    node = shutil.which("node")
    if not node or not AST_DETECT_SCRIPT.is_file():
        return None
    tmp_dir = Path(tempfile.mkdtemp(prefix="xeno_ast_"))
    try:
        entry_path = tmp_dir / "entry.js"
        entry_path.write_text(src, encoding="utf-8")
        args = [node, str(AST_DETECT_SCRIPT), str(entry_path)]
        for idx, ch in enumerate(extra_chunks or []):
            if isinstance(ch, Path):
                if ch.exists() and ch.is_file():
                    args.append(str(ch))
            elif isinstance(ch, str):
                if len(ch) < 4096 and "\n" not in ch and Path(ch).exists() and Path(ch).is_file():
                    args.append(ch)
                elif ch.strip():
                    cp = tmp_dir / f"chunk_{idx}.js"
                    cp.write_text(ch, encoding="utf-8")
                    args.append(str(cp))
        proc = subprocess.run(args, capture_output=True, text=True, timeout=60, encoding="utf-8", errors="replace")
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        return json.loads(proc.stdout)
    except Exception:
        return None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

def compute_capabilities(syms: dict) -> dict[str, bool]:

    g = syms.get("game_obj")
    ds = syms.get("entity_map_cls")
    cam = syms.get("cam") or {}
    gp = syms.get("game") or {}
    chat = syms.get("chat") or {}
    ent = syms.get("entity") or {}
    skin = syms.get("skin") or {}
    ml = syms.get("movlock") or {}
    mm = syms.get("minimap") or {}
    sp = syms.get("spec") or {}

    return {
        "zoom": bool(
            g and gp.get("camera") and gp.get("settings") and gp.get("loop")
            and cam.get("sizeVec") and cam.get("left") and cam.get("right")
            and cam.get("top") and cam.get("bottom")
        ),
        "skin": bool(
            g and gp.get("classes") and gp.get("config") and gp.get("player")
            and gp.get("playerId") and gp.get("setPlayer")
            and skin.get("wbCls") and skin.get("skinPath") and skin.get("speciesEnum")
            and skin.get("texLoad") and skin.get("hudState") and skin.get("fbPathFn")
        ),
        "movlock": bool(
            g and gp.get("network") and chat.get("sendFn")
            and all(ml.get(k) is not None for k in (
                "input", "movLock", "sendPtr", "rateFn", "ptrNextAt", "ptrPos",
                "screenToWorld", "ptrPrevX", "ptrPrevY", "lockPkt", "lockKey",
                "ptrPkt", "ptrXKey", "ptrYKey",
            ))
        ),
        "chatTrans": bool(
            g and ds and gp.get("network") and gp.get("player")
            and chat.get("sendFn") and chat.get("pkt") is not None and chat.get("key")
            and ent.get("holeVis")
        ),
        "entityHooks": bool(
            g and ds and ent.get("resDot") and ent.get("badge") and ent.get("animUpdate")
        ),
        "hideWorld": bool(
            g and ds and gp.get("map") and gp.get("loop")
        ),
        "showHoleAnimals": bool(
            g and ds and (ent.get("holeVis") or ent.get("opacityGetter"))
        ),
        "showUnderwaterAnimals": bool(
            g and ds and ent.get("divingAlphaGetter")
        ),
        "top1Dot": bool(
            g and mm.get("prop") and mm.get("worldToMinimap") and mm.get("tex")
        ),
        "antiKick": bool(
            g and gp.get("network") and chat.get("sendFn")
            and ml.get("ptrPkt") is not None and ml.get("ptrXKey") and ml.get("ptrYKey")
        ),
        "tps": bool(sp.get("jdCls") or sp.get("ucCls")),
        "spectate": bool(
            g and gp.get("network") and gp.get("map") and gp.get("classes")
            and all(sp.get(k) is not None for k in (
                "readerCls", "batchFn", "ucCls", "dec1", "dec2", "netCls", "sendStaticFn",
                "rawWs", "subprotoFn", "appendTicketFn", "fluxV4UrlFn", "fluxV4Fn",
                "clientVerFn", "platformFn", "entityTypeEnum", "foodEnum", "abilEnum", "wqProp",
                "camPkt", "camXKey", "camYKey", "camZKey", "lbPkt", "createPkt", "syncPkt",
                "destroyPkt", "destroyIdKey", "batchPkt", "helloPkt", "pingPkt", "chalPkt", "chalAnsPkt",
                "chalInKey", "chalOutKey", "viewportPkt", "vpWKey", "vpHKey", "specPkt",
            ))
        ),
    }

def detect_symbols(src: str, extra_chunks: list[Path | str] | None = None) -> dict:

    ast_res = _detect_symbols_via_node_ast(src, extra_chunks=extra_chunks)
    if ast_res is not None:
        _ast_missing: list[str] = []
        if not ast_res.get("game_obj"):
            _ast_missing.append("game_obj")
        if not ast_res.get("entity_map_cls"):
            _ast_missing.append("entity_map_cls")
        for _k in ("sizeVec", "left", "right", "top", "bottom"):
            if not (ast_res.get("cam") or {}).get(_k):
                _ast_missing.append(f"cam.{_k}")
        for _k in ("classes", "settings", "network", "loop", "camera", "map", "player", "config", "playerId", "setPlayer", "minimap", "resProp"):
            if not (ast_res.get("game") or {}).get(_k):
                _ast_missing.append(f"game.{_k}")
        _chat_d = ast_res.get("chat") or {}
        if not (_chat_d.get("sendFn") and _chat_d.get("pkt") is not None and _chat_d.get("key")):
            _ast_missing.append("chat")
        _ent_d = ast_res.get("entity") or {}
        for _k in ("resDot", "badge", "animUpdate", "holeVis", "speedProp", "boostingProp", "lowResProp", "hpHeightProp", "roundRectFn", "entTick", "p1BitesProp", "p2BitesProp"):
            if not _ent_d.get(_k):
                _ast_missing.append(f"entity.{_k}")
        if not _ent_d.get("baseFields"):
            _ast_missing.append("entity.baseFields")
        _skin_d = ast_res.get("skin") or {}
        for _k in ("wbCls", "skinPath", "speciesEnum", "texLoad", "hudState", "fbPathFn"):
            if not _skin_d.get(_k):
                _ast_missing.append(f"skin.{_k}")
        _ml_d = ast_res.get("movlock") or {}
        for _k in (
            "input", "movLock", "sendPtr", "rateFn", "ptrNextAt", "ptrPos",
            "screenToWorld", "ptrPrevX", "ptrPrevY", "lockPkt", "lockKey",
            "ptrPkt", "ptrXKey", "ptrYKey",
        ):
            if _ml_d.get(_k) is None:
                _ast_missing.append(f"movlock.{_k}")
        _mm_d = ast_res.get("minimap") or {}
        for _k in ("prop", "worldToMinimap", "tex"):
            if not _mm_d.get(_k):
                _ast_missing.append(f"minimap.{_k}")
        _sp_d = ast_res.get("spec") or {}
        for _k in (
            "readerCls", "batchFn", "ucCls", "dec1", "dec2", "netCls", "sendStaticFn",
            "rawWs", "subprotoFn", "appendTicketFn", "fluxV4UrlFn", "fluxV4Fn",
            "clientVerFn", "platformFn", "entityTypeEnum", "foodEnum", "abilEnum", "wqProp",
            "camPkt", "camXKey", "camYKey", "camZKey", "lbPkt", "createPkt", "syncPkt",
            "destroyPkt", "destroyIdKey", "batchPkt", "helloPkt", "pingPkt", "chalPkt", "chalAnsPkt",
            "chalInKey", "chalOutKey", "viewportPkt", "vpWKey", "vpHKey", "specPkt",
        ):
            if _sp_d.get(_k) is None:
                _ast_missing.append(f"spec.{_k}")
        if not _ast_missing:
            ast_res["detection_mode"] = "ast"
            ast_res["fallbacks"] = []
            ast_res["caps"] = compute_capabilities(ast_res)
            return ast_res

    all_texts = [src]
    for ch in (extra_chunks or []):
        try:
            if isinstance(ch, Path):
                if ch.exists() and ch.is_file():
                    all_texts.append(ch.read_text(encoding="utf-8", errors="ignore"))
            elif isinstance(ch, str):
                if len(ch) < 4096 and "\n" not in ch and Path(ch).exists() and Path(ch).is_file():
                    all_texts.append(Path(ch).read_text(encoding="utf-8", errors="ignore"))
                elif ch.strip():
                    all_texts.append(ch)
        except Exception:
            pass
    combined_src = "\n".join(all_texts) if len(all_texts) > 1 else src
    INVALID = {"this", "window", "self", "globalThis", "document", "Math", "PIXI"}

    dp_cls_anchor = re.search(
        r'this\.[A-Za-z0-9_$]+=\{global:[A-Za-z0-9_$]+,animals:[A-Za-z0-9_$]+,foods:[A-Za-z0-9_$]+,abilities:[A-Za-z0-9_$]+\}',
        combined_src,
    )
    dp_cls_name = None
    if dp_cls_anchor:
        hdr_slice = combined_src[max(0, dp_cls_anchor.start() - 600):dp_cls_anchor.start()]
        m_dp_cls = list(re.finditer(r'(?:([A-Za-z0-9_$]+)\s*=\s*class\b|\bclass\s+([A-Za-z0-9_$]+))', hdr_slice))
        if m_dp_cls:
            last_m = m_dp_cls[-1]
            dp_cls_name = last_m.group(1) or last_m.group(2)

    game_obj = None
    m = re.search(r'window\.([A-Za-z0-9_$]+)\s*=\s*\1[;,]', combined_src)
    if m and m.group(1) not in INVALID:
        game_obj = m.group(1)

    if not game_obj:
        m = re.search(
            r'setCustomLoop\((?:!0|true)\)[;,]\s*(?:(?:var|let|const)\s+)?([A-Za-z0-9_$]+)\s*=\s*new\s+[A-Za-z0-9_$]+',
            combined_src,
        )
        if m and m.group(1) not in INVALID:
            game_obj = m.group(1)

    if not game_obj and dp_cls_name:
        m = re.search(
            rf'(?:(?:var|let|const)\s+|[;,]\s*)([A-Za-z0-9_$]+)\s*=\s*new\s+{re.escape(dp_cls_name)}\b',
            combined_src,
        )
        if m and m.group(1) not in INVALID:
            game_obj = m.group(1)

    if not game_obj:
        prop_matches = re.findall(
            r'(?<![A-Za-z0-9_$])([A-Za-z0-9_$]+)\.(?:colors|SDK|audio|minimap|spookyNight|IDAllocator|textureBuilder|network|player|camera|loop|settings|map)\b',
            combined_src,
        )
        counts = Counter(ident for ident in prop_matches if ident not in INVALID)
        if counts:
            game_obj = counts.most_common(1)[0][0]

    m_ds = re.search(
        r'(?:([A-Za-z0-9_$]+)\s*=\s*class\b|\bclass\s+([A-Za-z0-9_$]+))\{[^{}]{0,160}constructor\(\)\{[^}]{0,450}Int32Array\(',
        combined_src,
    )
    entity_map_cls = (m_ds.group(1) or m_ds.group(2)) if m_ds else None

    m_cam = re.search(
        r'this\.([A-Za-z0-9_$]+)\.x=[A-Za-z0-9_$]+\*[A-Za-z0-9_$]+\+[A-Za-z0-9_$]+\*[A-Za-z0-9_$]+'
        r'[,;]this\.\1\.y=[A-Za-z0-9_$]+\*[A-Za-z0-9_$]+\+[A-Za-z0-9_$]+\*[A-Za-z0-9_$]+[;,]'
        r'(?:let|var|const)\s+([A-Za-z0-9_$]+)=this\.\1\.x/2/this\.zoom,([A-Za-z0-9_$]+)=this\.\1\.y/2/this\.zoom[;,]'
        r'(?:return\s+)?this\.([A-Za-z0-9_$]+)=this\.position\.x-\2[,;]'
        r'this\.([A-Za-z0-9_$]+)=this\.position\.x\+\2[,;]'
        r'this\.([A-Za-z0-9_$]+)=this\.position\.y-\3[,;]'
        r'this\.([A-Za-z0-9_$]+)=this\.position\.y\+\3',
        combined_src,
    )
    if m_cam:
        cam_fields = {
            "sizeVec": m_cam.group(1),
            "left":    m_cam.group(4),
            "right":   m_cam.group(5),
            "top":     m_cam.group(6),
            "bottom":  m_cam.group(7),
        }
    else:
        m_cam2 = re.search(
            r'(?:let|var|const)\s+([A-Za-z0-9_$]+)=this\.([A-Za-z0-9_$]+)\.x/2/this\.zoom,'
            r'([A-Za-z0-9_$]+)=this\.\2\.y/2/this\.zoom[;,]'
            r'.{0,60}?this\.([A-Za-z0-9_$]+)=this\.position\.x-\1[,;]'
            r'this\.([A-Za-z0-9_$]+)=this\.position\.x\+\1[,;]'
            r'this\.([A-Za-z0-9_$]+)=this\.position\.y-\3[,;]'
            r'this\.([A-Za-z0-9_$]+)=this\.position\.y\+\3',
            combined_src,
        )
        if m_cam2:
            cam_fields = {
                "sizeVec": m_cam2.group(2),
                "left":    m_cam2.group(4),
                "right":   m_cam2.group(5),
                "top":     m_cam2.group(6),
                "bottom":  m_cam2.group(7),
            }
        else:
            m_cam_sv = re.search(r'this\.([A-Za-z0-9_$]+)\.x/2/this\.zoom', combined_src)
            m_cam_bd = re.search(
                r'this\.([A-Za-z0-9_$]+)=(?:-1/0|-Infinity)[,;]'
                r'this\.([A-Za-z0-9_$]+)=(?:-1/0|-Infinity)[,;]'
                r'this\.([A-Za-z0-9_$]+)=(?:1/0|Infinity)[,;]'
                r'this\.([A-Za-z0-9_$]+)=(?:1/0|Infinity)',
                combined_src,
            )
            cam_fields = {
                "sizeVec": m_cam_sv.group(1) if m_cam_sv else None,
                "left":    m_cam_bd.group(1) if m_cam_bd else None,
                "top":     m_cam_bd.group(2) if m_cam_bd else None,
                "right":   m_cam_bd.group(3) if m_cam_bd else None,
                "bottom":  m_cam_bd.group(4) if m_cam_bd else None,
            }

    if dp_cls_anchor:
        ctor_idx = combined_src.rfind("constructor(", max(0, dp_cls_anchor.start() - 512), dp_cls_anchor.start())
        brace_idx = combined_src.find("{", ctor_idx) if ctor_idx != -1 else -1
        dp_src = _extract_braced_block(combined_src, brace_idx) or combined_src[dp_cls_anchor.start():dp_cls_anchor.start() + 1800]
    else:
        dp_src = combined_src

    m_cls = re.search(
        r'this\.([A-Za-z0-9_$]+)=\{global:[A-Za-z0-9_$]+,animals:[A-Za-z0-9_$]+,foods:[A-Za-z0-9_$]+,abilities:[A-Za-z0-9_$]+\}',
        dp_src,
    )
    m_net = re.search(
        r'this\.([A-Za-z0-9_$]+)=new\s+[A-Za-z0-9_$]+\(this\.([A-Za-z0-9_$]+)\.networking\.protocol',
        dp_src,
    )
    m_set_audio = re.search(r'new\s+[A-Za-z0-9_$]+\(this\.([A-Za-z0-9_$]+)\.audio\.volume\)', dp_src)
    m_cam_dp = re.search(
        r'this\.([A-Za-z0-9_$]+)=new\s+[A-Za-z0-9_$]+\(this\.([A-Za-z0-9_$]+)\.canvas,this\.[A-Za-z0-9_$]+\.interpolation\)',
        dp_src,
    )
    m_map_dp = re.search(
        r'this\.([A-Za-z0-9_$]+)=new\s+[A-Za-z0-9_$]+\(this\.([A-Za-z0-9_$]+)\.world,this\.colors\)',
        dp_src,
    )
    m_loop_hud = re.search(r'this\.([A-Za-z0-9_$]+)=new\s+([A-Za-z0-9_$]+)\(this\.([A-Za-z0-9_$]+)\.HUD\)', dp_src)
    if not m_loop_hud:
        m_loop_hud = re.search(r'new\s+[A-Za-z0-9_$]+\(this\.([A-Za-z0-9_$]+)\.HUD\)', dp_src)
        gp_minimap = None
        mm_cls_name = None
    else:
        gp_minimap = m_loop_hud.group(1)
        mm_cls_name = m_loop_hud.group(2)

    gp_classes  = m_cls.group(1) if m_cls else None
    gp_settings = (m_net.group(2) if m_net else None) or (m_set_audio.group(1) if m_set_audio else None)
    gp_network  = m_net.group(1) if m_net else None
    gp_loop     = (m_cam_dp.group(2) if m_cam_dp else None) or (m_map_dp.group(2) if m_map_dp else None) or (m_loop_hud.group(3) if m_loop_hud and m_loop_hud.lastindex >= 3 else (m_loop_hud.group(1) if m_loop_hud else None))
    gp_camera   = m_cam_dp.group(1) if m_cam_dp else None
    gp_map      = m_map_dp.group(1) if m_map_dp else None

    game_props = {
        "classes":  gp_classes,
        "settings": gp_settings,
        "network":  gp_network,
        "loop":     gp_loop,
        "camera":   gp_camera,
        "map":      gp_map,
        "minimap":  gp_minimap,
    }

    m_player = re.search(
        r'[A-Za-z0-9_$]+\(([A-Za-z0-9_$]+)\)\{if\(\1\.type!==[`\'"]animal[`\'"]\|\|!\1\.animalConfig\?\.animalResource\)return this[;,]this\.([A-Za-z0-9_$]+)=\1[,;]',
        combined_src,
    )
    game_props["player"] = m_player.group(2) if m_player else None

    m_cfg_dp = re.search(
        r'this\.colors=[A-Za-z0-9_$]+[,;]this\.([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+[,;]this\.SDK=',
        dp_src,
    )
    if not m_cfg_dp:
        cfg_matches = re.findall(r'\.([A-Za-z0-9_$]+)\.(?:s3PublicUrl|axisURL)\b', combined_src)
        game_props["config"] = Counter(cfg_matches).most_common(1)[0][0] if cfg_matches else None
    else:
        game_props["config"] = m_cfg_dp.group(1)

    m_pid = re.search(
        r'resourceBar\[this\.animalConfig\.animalResource\.type\],this\.id===[A-Za-z0-9_$]+\.([A-Za-z0-9_$]+)&&[A-Za-z0-9_$]+\.([A-Za-z0-9_$]+)\(this\)',
        combined_src,
    )
    game_props["playerId"] = m_pid.group(1) if m_pid else None
    game_props["setPlayer"] = m_pid.group(2) if m_pid else None

    m_res_prop = re.search(
        r'this\.([A-Za-z0-9_$]+)=\{xp:0,oxygen:100,rank:0,resource:\{value:100',
        dp_src or combined_src,
    ) or re.search(
        r'\.on\(20,function\([A-Za-z0-9_$]+\)\{[A-Za-z0-9_$]+\.([A-Za-z0-9_$]+)\.resource\.value=',
        combined_src,
    )
    game_props["resProp"] = m_res_prop.group(1) if m_res_prop else None
    m_loop_raf = re.search(
        r'this\.loop\s*=\s*requestAnimationFrame\(this\.([A-Za-z0-9_$]+)\)',
        combined_src,
    ) or re.search(
        r'requestAnimationFrame\(this\.([A-Za-z0-9_$]+)\)',
        combined_src,
    )
    game_props["loopRafCb"] = m_loop_raf.group(1) if m_loop_raf else None

    m_chat = re.search(
        r'hud:chat\.loginRequired.{0,600}?\.([A-Za-z0-9_$]+)\((\d+),\{([A-Za-z0-9_$]+):[A-Za-z0-9_$]+\}\)',
        combined_src,
    ) or re.search(
        r'play\([`\'"]click[`\'"]\)[;,]\s*(?:let|var|const)\s+[A-Za-z0-9_$]+=[A-Za-z0-9_$]+\?\.trim\(\)[;,][^;]{0,120}?\.([A-Za-z0-9_$]+)\((\d+),\{([A-Za-z0-9_$]+):[A-Za-z0-9_$]+\}\)',
        combined_src,
    )
    chat_syms = (
        {"sendFn": m_chat.group(1), "pkt": int(m_chat.group(2)), "key": m_chat.group(3)}
        if m_chat
        else {"sendFn": None, "pkt": None, "key": None}
    )

    m_res_dot = re.search(
        r'this\.container\.addChild\(this\.body,this\.name,this\.arenaWins,this\.([A-Za-z0-9_$]+),this\.HUD\)',
        combined_src,
    ) or re.search(
        r'this\.([A-Za-z0-9_$]+)\.tint=[A-Za-z0-9_$]+\.colors\.ui\.resourceBar\[',
        combined_src,
    )
    m_badge = re.search(
        r'this\.([A-Za-z0-9_$]+)!==null\)\{(?:let|var|const)\s+[A-Za-z0-9_$]+=this\.name\.width/2\+4',
        combined_src,
    ) or re.search(
        r'this\.([A-Za-z0-9_$]+)\.position\.set\(this\.name\.position\.x-[A-Za-z0-9_$]+\*Math\.cos',
        combined_src,
    )
    m_anim_upd = re.search(
        r'([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+\)\{if\(!this\.skinAnimator\)return;[^}]{0,220}?this\.skinAnimator\.update\(',
        combined_src,
    )
    m_hole_vis = re.search(
        r'if\(this\.hole&&\(this\.([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+\.readBoolean\(\)\)',
        combined_src,
    ) or re.search(
        r'this\.hole&&!this\.([A-Za-z0-9_$]+)\)\([A-Za-z0-9_$]+=this\.hole\)',
        combined_src,
    )

    m_wb = re.search(
        r'(?:([A-Za-z0-9_$]+)=class(?:\s+[A-Za-z0-9_$]+)?|class\s+([A-Za-z0-9_$]+))\s+extends\s+([A-Za-z0-9_$]+)\{[^}]{0,120}?skinAnimator;',
        combined_src,
    )
    wb_cls = (m_wb.group(1) or m_wb.group(2)) if m_wb else None
    iv_cls = m_wb.group(3) if m_wb else None

    wb_body = ""
    iv_body = ""
    base_fields_set: set[str] = set()
    if m_wb:
        wb_brace = combined_src.find("{", m_wb.start())
        wb_body = _extract_braced_block(combined_src, wb_brace)
        if iv_cls:
            m_iv = re.search(
                rf'(?:{re.escape(iv_cls)}=class(?:\s+[A-Za-z0-9_$]+)?|class\s+{re.escape(iv_cls)})\s+extends\s+[A-Za-z0-9_$]+\{{',
                combined_src,
            )
            if m_iv:
                iv_body = _extract_braced_block(combined_src, m_iv.end() - 1)
        _js_kw = {
            "return", "let", "const", "var", "if", "else", "for", "while", "async",
            "static", "get", "set", "super", "this", "true", "false", "null", "void",
            "break", "continue", "switch", "case", "default", "throw", "try", "catch",
        }
        for _body in (iv_body, wb_body):
            if not _body:
                continue
            base_fields_set.update(re.findall(r'this\.([A-Za-z0-9_$]+)\s*=', _body))
            base_fields_set.update(re.findall(r'(?<=[;{}])([A-Za-z0-9_$]+)\s*(?:=|;)', _body))
        base_fields_set -= _js_kw

    m_op_get = re.search(
        r'get\s+([A-Za-z0-9_$]+)\(\)\{let\s+[A-Za-z0-9_$]+=super\.\1[;,][^}]*?this\.hole[^}]*?(?:fennec_fox|\.3\s*:)',
        wb_body or combined_src,
    )
    m_dive_get = re.search(
        r'get\s+([A-Za-z0-9_$]+)\(\)\{let\s+[A-Za-z0-9_$]+=1[;,]\s*return\s+this\.effects\.diving&&[^}]*?\.15\s*:[^}]*?\}',
        wb_body or combined_src,
    )
    m_ren_tick = re.search(
        r'get\s+renderable\(\)\{return\(this\.([A-Za-z0-9_$]+)===([A-Za-z0-9_$]+)\.\1\b',
        iv_body or combined_src,
    )

    m_spd = re.search(
        r'this\.([A-Za-z0-9_$]+)=this\.position\.distance\([A-Za-z0-9_$]+\)/[A-Za-z0-9_$]+[,;]',
        combined_src,
    )
    m_bst = re.search(
        r'this\.([A-Za-z0-9_$]+)=this\.status\.boosting\b',
        combined_src,
    )
    m_lowres = re.search(
        r'let\s+([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+;if\(!\1\|\|!\1\.spawned\)return\s+null;if\(!\1\.([A-Za-z0-9_$]+)\)',
        combined_src,
    ) or re.search(
        r'this\.([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+,this\.shivering=',
        combined_src,
    )
    m_hq = re.search(
        r'this\.health\.y=-\(this\.size\.y\+this\.([A-Za-z0-9_$]+)\)/2-4',
        combined_src,
    )
    m_rr = re.search(
        r'this\.health\.wrapper\.clear\(\),this\.health\.wrapper\.([A-Za-z0-9_$]+)\(0,0,this\.health\.size\.x,this\.health\.size\.y,',
        combined_src,
    )
    m_p1b = re.search(
        r'this\.player1\?\.name\.text.{0,100}?Bites:\s*\$\{this\.([A-Za-z0-9_$]+)\}',
        combined_src,
    )
    m_p2b = re.search(
        r'this\.player2\?\.name\.text.{0,100}?Bites:\s*\$\{this\.([A-Za-z0-9_$]+)\}',
        combined_src,
    )
    m_inview = None
    if cam_fields.get("left") and cam_fields.get("right"):
        m_inview = re.search(
            rf'([A-Za-z0-9_$]+)\(\)\{{[^}}]{{0,300}}?this\.position\.x[^}}]{{0,120}}?\.{re.escape(cam_fields["left"])}[^}}]{{0,120}}?\.{re.escape(cam_fields["right"])}',
            iv_body or wb_body or combined_src,
        )
    hide_base_prop = None
    _hb_skip = {
        "flying", "usingAbility1", "sprites", "hole", "spawned", "destroyed", "visible",
        "base", "diving", "parked", "shivering", "skin", "body", "container", "effects", "skinAnimator",
    }
    _hb_src = wb_body or combined_src
    for m_hb in re.finditer(r'this\.flying\b[^;{}]{0,120}?this\.usingAbility1\b[^;{}]{0,80}|this\.usingAbility1\b[^;{}]{0,120}?this\.flying\b[^;{}]{0,80}', _hb_src):
        for cand in re.findall(r'this\.([A-Za-z0-9_$]+)', m_hb.group(0)):
            if cand not in _hb_skip:
                hide_base_prop = cand
                break
        if hide_base_prop:
            break
    m_fx_vis = re.search(
        r'attach\([^)]*\)\{[^}]*\}(?:(?!\bclass\b).){0,800}?detach\([^)]*\)\{[^}]*\}(?:(?!\bclass\b).){0,800}?render\([^)]*\)\{[^}]{0,120}?!this\.([A-Za-z0-9_$]+)\(\)',
        combined_src,
    )
    gfx_arr = None
    _gfx_src = iv_body or wb_body or ""
    if _gfx_src:
        for cand in re.findall(r'this\.([A-Za-z0-9_$]+)=\[\]', _gfx_src) + re.findall(r'(?<=[;{}])([A-Za-z0-9_$]+)=\[\]', _gfx_src):
            if cand in ("children", "layers"):
                continue
            if re.search(rf'this\.{re.escape(cand)}\.push\(', _gfx_src):
                gfx_arr = cand
                break

    m_set_owner_pos = re.search(
        r'([A-Za-z0-9_$]+)\(([A-Za-z0-9_$]+)\)\{[^}]{0,120}?this\.previous\.position\.set\(\2\),this\.position\.set\(\2\),this\.container\.position\.set\(\2\.x,\2\.y\)',
        iv_body or combined_src,
    )

    entity_syms = {
        "resDot":            m_res_dot.group(1)  if m_res_dot  else None,
        "badge":             m_badge.group(1)    if m_badge    else None,
        "animUpdate":        m_anim_upd.group(1) if m_anim_upd else None,
        "holeVis":           m_hole_vis.group(1) if m_hole_vis else None,
        "opacityGetter":     m_op_get.group(1)   if m_op_get   else None,
        "divingAlphaGetter": m_dive_get.group(1) if m_dive_get else None,
        "entTick":           m_ren_tick.group(1) if m_ren_tick else None,
        "netCls":            m_ren_tick.group(2) if m_ren_tick else None,
        "speedProp":         m_spd.group(1)      if m_spd      else None,
        "boostingProp":      m_bst.group(1)      if m_bst      else None,
        "lowResProp":        m_lowres.group(m_lowres.lastindex) if m_lowres else None,
        "hpHeightProp":      m_hq.group(1)       if m_hq       else None,
        "roundRectFn":       m_rr.group(1)       if m_rr       else None,
        "p1BitesProp":       m_p1b.group(1)      if m_p1b      else None,
        "p2BitesProp":       m_p2b.group(1)      if m_p2b      else None,
        "inViewFn":          m_inview.group(1)   if m_inview   else None,
        "hideBaseProp":      hide_base_prop,
        "fxVisFn":           m_fx_vis.group(1)   if m_fx_vis   else None,
        "gfxArr":            gfx_arr,
        "setOwnerPosFn":     m_set_owner_pos.group(1) if m_set_owner_pos else None,
        "baseFields":        sorted(base_fields_set),
    }

    m_lv_sp = re.search(
        r'get\s+([A-Za-z0-9_$]+)\(\)\{if\(this\.#[A-Za-z0-9_$]+\)return`\$\{[^}]+\.s3PublicUrl\}/items/\$\{this\.#[A-Za-z0-9_$]+\}/`[;,]\s*(?:let|var|const)\s+[A-Za-z0-9_$]+=([A-Za-z0-9_$]+)\[this\.species\]',
        combined_src,
    )
    m_sp_fallback = None if m_lv_sp else re.search(
        r'([A-Za-z0-9_$]+)=function\([A-Za-z0-9_$]+\)\{return\s+[A-Za-z0-9_$]+\[[A-Za-z0-9_$]+\.mouse=0\]=[`\'"]mouse[`\'"]',
        combined_src,
    )
    m_tex_load = re.search(
        r'async\s+setSkinAnimation\([^)]*\)\{[^}]{0,260}?=>([A-Za-z0-9_$]+)\(this\.',
        combined_src,
    ) or re.search(
        r'async\s+function\s+([A-Za-z0-9_$]+)\([^)]*\)\{[^}]{0,180}?placeholder\.webp',
        combined_src,
    )
    m_hud_state = re.search(
        r'([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+\(\{mirror:(?:!1|false),pressingDash:(?:!1|false)',
        combined_src,
    )
    m_fb_path = re.search(
        r'async\s+([A-Za-z0-9_$]+)\(\)\{if\(!this\.skin\)return\s+this\.[A-Za-z0-9_$]+\+[`\'"]/[`\'"]',
        combined_src,
    )

    m_skin_unload = re.search(
        r'static\s+([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+\)\{[^}]{0,240}?/items/\$\{',
        combined_src,
    )

    skin_syms = {
        "wbCls":        wb_cls,
        "skinPath":     m_lv_sp.group(1) if m_lv_sp else None,
        "speciesEnum":  m_lv_sp.group(2) if m_lv_sp else (m_sp_fallback.group(1) if m_sp_fallback else None),
        "texLoad":      m_tex_load.group(1) if m_tex_load else None,
        "hudState":     m_hud_state.group(1) if m_hud_state else None,
        "fbPathFn":     m_fb_path.group(1) if m_fb_path else None,
        "skinUnloadFn": m_skin_unload.group(1) if m_skin_unload else None,
    }

    m_inp_dp = re.search(
        r'this\.([A-Za-z0-9_$]+)=new\s+[A-Za-z0-9_$]+\(this\.SDK\.isMobile\)',
        dp_src,
    ) or re.search(r'\.([A-Za-z0-9_$]+)\.pointerPosition\b', combined_src)
    m_lock = re.search(
        r'this\.[A-Za-z0-9_$]+\([`\'"]lockMoves[`\'"],[A-Za-z0-9_$]+\)&&\(([A-Za-z0-9_$]+)\.([A-Za-z0-9_$]+)\|\|![A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\?\.arena\)\)\{\1\.\2=!\1\.\2[;,][^}]{0,160}?\.([A-Za-z0-9_$]+)\((\d+),\{([A-Za-z0-9_$]+):\1\.\2\}\)',
        combined_src,
    )
    m_lock_msg = None if m_lock else re.search(
        r'hud:ui\.movementLocked.{0,120}?\.([A-Za-z0-9_$]+)\((\d+),\{([A-Za-z0-9_$]+):[A-Za-z0-9_$]+\.([A-Za-z0-9_$]+)\}\)',
        combined_src,
    )
    m_cp_loop = re.search(
        r'setInterval\(\(\)=>\{(?:let|var|const)\s+[A-Za-z0-9_$]+=performance\.now\(\)[;,]\s*![A-Za-z0-9_$]+\.([A-Za-z0-9_$]+)&&[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+&&[A-Za-z0-9_$]+>=this\.([A-Za-z0-9_$]+)-1&&this\.([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+\)\},\d+\)',
        combined_src,
    )
    m_cp_oy = re.search(
        r'([A-Za-z0-9_$]+)\(([A-Za-z0-9_$]+)\)\{[A-Za-z0-9_$]+\.SDK\.isMobile\?this\.mobile\?\.\1\(\):this\.pointer\?\.\1\(\)[;,]\s*(?:let|var|const)\s+[A-Za-z0-9_$]+=(?:1e3|1000)/this\.([A-Za-z0-9_$]+)\(\)[;,]\s*this\.([A-Za-z0-9_$]+)=Math\.max\(this\.\4,\2-[A-Za-z0-9_$]+\)\+[A-Za-z0-9_$]+\}',
        combined_src,
    )
    m_sp_oy = re.search(
        r'\.([A-Za-z0-9_$]+)\(this\.([A-Za-z0-9_$]+)\),([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+\.toPrecision\([A-Za-z0-9_$]+\.x,[^)]+,16\),([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+\.toPrecision\([A-Za-z0-9_$]+\.y,[^)]+,16\)[;,]\(\3!==this\.([A-Za-z0-9_$]+)\|\|\4!==this\.([A-Za-z0-9_$]+)\)&&\(this\.\5=\3,this\.\6=\4,[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\((\d+),\{([A-Za-z0-9_$]+):\3,([A-Za-z0-9_$]+):\4\}\)\)',
        combined_src,
    )
    m_op_oy = None if m_sp_oy else re.search(
        r'addDirection\(this\.[A-Za-z0-9_$]+,this\.[A-Za-z0-9_$]+\*\d+\)[;,]\s*(?:let|var|const)\s+([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+\.toPrecision\([^)]+\),([A-Za-z0-9_$]+)=[A-Za-z0-9_$]+\.toPrecision\([^)]+\)[;,]\(\1!==this\.([A-Za-z0-9_$]+)\|\|\2!==this\.([A-Za-z0-9_$]+)\)&&\([^)]+\((\d+),\{([A-Za-z0-9_$]+):\1,([A-Za-z0-9_$]+):\2\}\)\)',
        combined_src,
    )
    m_cam_l2w = None if m_sp_oy else re.search(
        r'([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+,[A-Za-z0-9_$]+\)\{(?:let|var|const)\s+[A-Za-z0-9_$]+=[A-Za-z0-9_$]+\s+instanceof\s+[A-Za-z0-9_$]+\?[A-Za-z0-9_$]+:new\s+[A-Za-z0-9_$]+\([A-Za-z0-9_$]+,[A-Za-z0-9_$]+\)[;,]\s*return\s+new\s+[A-Za-z0-9_$]+\(\([A-Za-z0-9_$]+\.x-this\.canvas\.width/2\)/this\.zoom',
        combined_src,
    )

    movlock_syms = {
        "input":         m_inp_dp.group(1) if m_inp_dp else None,
        "movLock":       (m_lock.group(2) if m_lock else None) or (m_lock_msg.group(4) if m_lock_msg else None) or (m_cp_loop.group(1) if m_cp_loop else None),
        "sendPtr":       (m_cp_loop.group(3) if m_cp_loop else None) or (m_cp_oy.group(1) if m_cp_oy else None),
        "rateFn":        m_cp_oy.group(3) if m_cp_oy else None,
        "ptrNextAt":     (m_cp_loop.group(2) if m_cp_loop else None) or (m_cp_oy.group(4) if m_cp_oy else None),
        "ptrPos":        m_sp_oy.group(2) if m_sp_oy else None,
        "screenToWorld": (m_sp_oy.group(1) if m_sp_oy else None) or (m_cam_l2w.group(1) if m_cam_l2w else None),
        "ptrPrevX":      (m_sp_oy.group(5) if m_sp_oy else None) or (m_op_oy.group(3) if m_op_oy else None),
        "ptrPrevY":      (m_sp_oy.group(6) if m_sp_oy else None) or (m_op_oy.group(4) if m_op_oy else None),
        "lockPkt":       int(m_lock.group(4)) if m_lock else (int(m_lock_msg.group(2)) if m_lock_msg else None),
        "lockKey":       (m_lock.group(5) if m_lock else None) or (m_lock_msg.group(3) if m_lock_msg else None),
        "ptrPkt":        int(m_sp_oy.group(7)) if m_sp_oy else (int(m_op_oy.group(5)) if m_op_oy else None),
        "ptrXKey":       (m_sp_oy.group(8) if m_sp_oy else None) or (m_op_oy.group(6) if m_op_oy else None),
        "ptrYKey":       (m_sp_oy.group(9) if m_sp_oy else None) or (m_op_oy.group(7) if m_op_oy else None),
    }

    m_mm_tex = re.search(r'this\.([A-Za-z0-9_$]+)=await\s+[A-Za-z0-9_$]+\([`\'"]circle_32[`\'"]\)', combined_src)
    m_mm_w2m = re.search(r'([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+\)\{(?:let|var|const)\s+[A-Za-z0-9_$]+=this\.sprite\.width/[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\.shape\.width[;,]return\s+new\s+[A-Za-z0-9_$]+\(', combined_src)
    minimap_syms = {
        "prop": gp_minimap,
        "worldToMinimap": m_mm_w2m.group(1) if m_mm_w2m else None,
        "tex": m_mm_tex.group(1) if m_mm_tex else None,
    }

    m_pc = re.search(r'([A-Za-z0-9_$]+)=class\s+[A-Za-z0-9_$]+\{[^}]*?static\s+fromPrecision\(', combined_src) or re.search(r'\bclass\s+([A-Za-z0-9_$]+)\{[^}]*?static\s+fromPrecision\(', combined_src)
    m_ic = re.search(r'function\s+([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+,[A-Za-z0-9_$]+,[A-Za-z0-9_$]+\)\{for\(;[A-Za-z0-9_$]+\.offset<[A-Za-z0-9_$]+\.byteLength;\)\{', combined_src)
    m_uc = re.search(r'([A-Za-z0-9_$]+)=class\s+[A-Za-z0-9_$]+\{[^}]*?static\s+on\([^)]*\)\{[^}]*?=([A-Za-z0-9_$]+)\[[A-Za-z0-9_$]+\][^}]*?static\s+decode\([^)]*\)\{([A-Za-z0-9_$]+)\(', combined_src)
    m_bd = re.search(r'([A-Za-z0-9_$]+)=class\s+[A-Za-z0-9_$]+\{[^}]*?static\s+on\([^)]*\)\{[^}]*?=([A-Za-z0-9_$]+)\[[A-Za-z0-9_$]+\][^}]*?static\s+handle\([^)]*\)\{[^}]*?new\s+[A-Za-z0-9_$]+\(', combined_src)
    m_nk = re.search(r'([A-Za-z0-9_$]+)=class\s+[A-Za-z0-9_$]+\s+extends\s+[A-Za-z0-9_$]+\{[^}]{0,250}this\.readyState=[`\'"]closed[`\'"]', combined_src)
    m_ya = re.search(r'static\s+([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+,[A-Za-z0-9_$]+\)\{[^}]*?if\(([A-Za-z0-9_$]+)\[[A-Za-z0-9_$]+\]\)return\s+\2\[[A-Za-z0-9_$]+\]\.encode\(', combined_src)
    m_mo = re.search(r'async\s+[A-Za-z0-9_$]+\([^)]*\)\{(?:(?!async\s+[A-Za-z0-9_$]+\().){0,320}?new\s+([A-Za-z0-9_$]+)\([^,]+,\s*([A-Za-z0-9_$]+)\([^)]*\)\)(?:(?!async\s+[A-Za-z0-9_$]+\().){0,260}?WebSocket upgrade timed out', combined_src)
    m_v4u = re.search(r'\b([A-Za-z0-9_$]+)\(e\.wsUrl\)', combined_src)
    m_kd = re.search(r'([A-Za-z0-9_$]+)\(\{sitekey:', combined_src)
    m_ub = re.search(r'new\s+URL\([A-Za-z0-9_$]+\?([A-Za-z0-9_$]+)\(', combined_src)
    m_pf = re.search(r'\.searchParams\.set\([`\'"]pf[`\'"],([A-Za-z0-9_$]+)\(\)\)', combined_src)
    m_vid = re.search(r'([A-Za-z0-9_$]+)\(\);return\s+[A-Za-z0-9_$]+&&[A-Za-z0-9_$]+\.searchParams\.set\([`\'"]vid[`\'"]', combined_src)
    m_lb_v4 = re.search(r'await\s+([A-Za-z0-9_$]+)\(\),', combined_src)
    m_ky = re.search(r':await\s+([A-Za-z0-9_$]+)\([A-Za-z0-9_$]+,[A-Za-z0-9_$]+\)', combined_src)
    m_pu = re.search(r'([A-Za-z0-9_$]+)\[[A-Za-z0-9_$]+\.readUint8\(\)\][^}]*?case[`\'"]food[`\'"]:[A-Za-z0-9_$]+=[A-Za-z0-9_$]+\.create\([A-Za-z0-9_$]+,([A-Za-z0-9_$]+)\[[^}]*?case[`\'"]ability[`\'"]:[A-Za-z0-9_$]+=[A-Za-z0-9_$]+\.create\([A-Za-z0-9_$]+,([A-Za-z0-9_$]+)\[', combined_src)
    m_wq = re.search(r'fromPrecision\([A-Za-z0-9_$]+\.readUint16\(\),this\.constructor\.([A-Za-z0-9_$]+),16\)', wb_body or combined_src)
    m_cam_sync = re.search(r'fromPrecision\([A-Za-z0-9_$]+\.([A-Za-z0-9_$]+),[^)]+\.bounds\.max\.x,16\)[^}]*?fromPrecision\([A-Za-z0-9_$]+\.([A-Za-z0-9_$]+),[^)]+\.bounds\.max\.y,16\).{0,260}?fromPrecision\([A-Za-z0-9_$]+\.([A-Za-z0-9_$]+),15,8\)', combined_src)
    m_p_cam = re.search(r'\.on\((\d+),function\([A-Za-z0-9_$]+\)\{[^}]{0,80}?\.synchronize\([A-Za-z0-9_$]+\)\}', combined_src)
    m_p_lb = re.search(r'\.on\((\d+),function\([A-Za-z0-9_$]+\)\{.{0,80}?for\(let\s+[A-Za-z0-9_$]+=0;[A-Za-z0-9_$]+<10;[A-Za-z0-9_$]+\+\+\)\{[^}]*?readUint32\(\)', combined_src)
    m_p_cr = re.search(r'\.on\((\d+),function\([A-Za-z0-9_$]+\)\{if\([A-Za-z0-9_$]+\[[A-Za-z0-9_$]+\.readUint8\(!1\)\]===`animal`', combined_src)
    m_p_sy = re.search(r'\.on\((\d+),function\([A-Za-z0-9_$]+\)\{let\s+[A-Za-z0-9_$]+=[A-Za-z0-9_$]+\.readBits\(14\)', combined_src)
    m_p_ds = re.search(r'\.on\((\d+),function\([A-Za-z0-9_$]+\)\{if\([A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\([A-Za-z0-9_$]+\.([A-Za-z0-9_$]+)\)\)\{[^}]{0,260}?\.eatenBy\(', combined_src)
    m_p_ch = re.search(r'\.on\((\d+),function\(([A-Za-z0-9_$]+)\)\{[^}]*?\.([A-Za-z0-9_$]+)\((\d+),\{([A-Za-z0-9_$]+):\2\.([A-Za-z0-9_$]+)\}\)', combined_src)
    m_p_ba = re.search(r'\.on\((\d+),function\([A-Za-z0-9_$]+\)\{(?:let|var|const)\s+[A-Za-z0-9_$]+=[A-Za-z0-9_$]+\.readUint32\(\)[;,]([A-Za-z0-9_$]+)\.push\(', combined_src)
    m_p_he = re.search(r'\.on\((\d+),function\([A-Za-z0-9_$]+\)\{.{0,120}?protocolVersion', combined_src)
    m_p_po = re.search(r'\.on\((\d+),function\(\)\{.{0,120}?\.ping=', combined_src)
    m_p_pi = re.search(r'readyState===[`\'"]open[`\'"]&&\([^)]+?\.([A-Za-z0-9_$]+)\((\d+)\)\)', combined_src)
    m_p_vp = re.search(r'\.([A-Za-z0-9_$]+)\((\d+),\{([A-Za-z0-9_$]+):this\.canvas\.width/[^,]+,([A-Za-z0-9_$]+):this\.canvas\.height/', combined_src)
    m_p_sp = re.search(r'\.([A-Za-z0-9_$]+)\((\d+)\),[A-Za-z0-9_$]+\.currentScreen=[`\'"]spectating[`\'"]', combined_src)
    m_scr = re.search(r'([A-Za-z0-9_$]+)\.currentScreen=[`\'"]spectating[`\'"]', combined_src)
    m_p_lsp = re.search(r'\.([A-Za-z0-9_$]+)\((\d+)\),[A-Za-z0-9_$]+\.currentScreen=[`\'"]menu[`\'"]', combined_src)
    m_xp_cls = re.search(
        r'([A-Za-z0-9_$]+)=class(?:\s+[A-Za-z0-9_$]+)?\{static\s+[A-Za-z0-9_$]+=new\s+Set\b[^}]{0,500}#c7b753[^}]{0,120}#fdca5b',
        combined_src,
    )

    spec_syms = {
        "readerCls": m_pc.group(1) if m_pc else None,
        "batchFn": m_ic.group(1) if m_ic else (m_uc.group(3) if m_uc else None),
        "ucCls": m_uc.group(1) if m_uc else None,
        "bdCls": m_bd.group(1) if m_bd else None,
        "jdCls": m_p_ba.group(2) if m_p_ba else None,
        "dec1": m_bd.group(2) if m_bd else None,
        "dec2": m_uc.group(2) if m_uc else None,
        "enc": m_ya.group(2) if m_ya else None,
        "netCls": m_nk.group(1) if m_nk else None,
        "sendStaticFn": m_ya.group(1) if m_ya else None,
        "rawWs": m_mo.group(1) if m_mo else None,
        "subprotoFn": m_mo.group(2) if m_mo else None,
        "appendTicketFn": m_ub.group(1) if m_ub else None,
        "fluxV4UrlFn": m_v4u.group(1) if m_v4u else None,
        "fluxV4Fn": m_ky.group(1) if m_ky else None,
        "clientVerFn": m_lb_v4.group(1) if m_lb_v4 else None,
        "platformFn": m_pf.group(1) if m_pf else None,
        "vidFn": m_vid.group(1) if m_vid else None,
        "turnstileFn": m_kd.group(1) if m_kd else None,
        "entityTypeEnum": m_pu.group(1) if m_pu else None,
        "foodEnum": m_pu.group(2) if m_pu else None,
        "abilEnum": m_pu.group(3) if m_pu else None,
        "wqProp": m_wq.group(1) if m_wq else None,
        "camPkt": int(m_p_cam.group(1)) if m_p_cam else None,
        "camXKey": m_cam_sync.group(1) if m_cam_sync else None,
        "camYKey": m_cam_sync.group(2) if m_cam_sync else None,
        "camZKey": m_cam_sync.group(3) if m_cam_sync else None,
        "lbPkt": int(m_p_lb.group(1)) if m_p_lb else None,
        "createPkt": int(m_p_cr.group(1)) if m_p_cr else None,
        "syncPkt": int(m_p_sy.group(1)) if m_p_sy else None,
        "destroyPkt": int(m_p_ds.group(1)) if m_p_ds else None,
        "destroyIdKey": m_p_ds.group(2) if m_p_ds else None,
        "batchPkt": int(m_p_ba.group(1)) if m_p_ba else None,
        "helloPkt": int(m_p_he.group(1)) if m_p_he else None,
        "pingPkt": int(m_p_pi.group(2)) if m_p_pi else None,
        "pongPkt": int(m_p_po.group(1)) if m_p_po else None,
        "chalPkt": int(m_p_ch.group(1)) if m_p_ch else None,
        "chalAnsPkt": int(m_p_ch.group(4)) if m_p_ch else None,
        "chalInKey": m_p_ch.group(6) if m_p_ch else None,
        "chalOutKey": m_p_ch.group(5) if m_p_ch else None,
        "viewportPkt": int(m_p_vp.group(2)) if m_p_vp else None,
        "vpWKey": m_p_vp.group(3) if m_p_vp else None,
        "vpHKey": m_p_vp.group(4) if m_p_vp else None,
        "specPkt": int(m_p_sp.group(2)) if m_p_sp else None,
        "leaveSpecPkt": int(m_p_lsp.group(2)) if m_p_lsp else None,
        "screenState": m_scr.group(1) if m_scr else None,
        "xpGainCls": m_xp_cls.group(1) if m_xp_cls else None,
    }

    regex_filled = False
    if ast_res is not None:
        def _pick(a_val, r_val):
            nonlocal regex_filled
            if a_val is not None:
                return a_val
            if r_val is not None:
                regex_filled = True
            return r_val

        game_obj = _pick(ast_res.get("game_obj"), game_obj)
        entity_map_cls = _pick(ast_res.get("entity_map_cls"), entity_map_cls)
        a_cam = ast_res.get("cam") or {}
        for k in cam_fields:
            cam_fields[k] = _pick(a_cam.get(k), cam_fields[k])
        a_game = ast_res.get("game") or {}
        for k in game_props:
            game_props[k] = _pick(a_game.get(k), game_props[k])
        a_chat = ast_res.get("chat") or {}
        for k in chat_syms:
            chat_syms[k] = _pick(a_chat.get(k), chat_syms[k])
        a_ent = ast_res.get("entity") or {}
        for k in (
            "resDot", "badge", "animUpdate", "holeVis", "opacityGetter",
            "divingAlphaGetter", "entTick", "netCls", "speedProp", "boostingProp",
            "lowResProp", "hpHeightProp", "roundRectFn", "p1BitesProp", "p2BitesProp",
            "inViewFn", "hideBaseProp", "fxVisFn", "gfxArr", "setOwnerPosFn",
        ):
            entity_syms[k] = _pick(a_ent.get(k), entity_syms[k])
        a_bf = a_ent.get("baseFields") or []
        if a_bf:
            entity_syms["baseFields"] = sorted(set(a_bf) | set(entity_syms["baseFields"]))
        elif entity_syms["baseFields"]:
            regex_filled = True
        a_skin = ast_res.get("skin") or {}
        for k in skin_syms:
            skin_syms[k] = _pick(a_skin.get(k), skin_syms[k])
        a_ml = ast_res.get("movlock") or {}
        for k in movlock_syms:
            movlock_syms[k] = _pick(a_ml.get(k), movlock_syms[k])
        a_mm = ast_res.get("minimap") or {}
        for k in minimap_syms:
            minimap_syms[k] = _pick(a_mm.get(k), minimap_syms[k])
        a_sp = ast_res.get("spec") or {}
        for k in spec_syms:
            spec_syms[k] = _pick(a_sp.get(k), spec_syms[k])
        detection_mode = "ast+regex" if regex_filled else "ast"
    else:
        detection_mode = "regex"

    fallbacks: list[str] = []
    if not game_obj:
        fallbacks.append("game_obj")
    if not entity_map_cls:
        fallbacks.append("entity_map_cls")
    for k in ("sizeVec", "left", "right", "top", "bottom"):
        if not cam_fields.get(k):
            fallbacks.append(f"cam.{k}")
    for k in ("classes", "settings", "network", "loop", "camera", "map", "player", "config", "playerId", "setPlayer", "minimap"):
        if not game_props.get(k):
            fallbacks.append(f"game.{k}")
    if not (chat_syms.get("sendFn") and chat_syms.get("pkt") is not None and chat_syms.get("key")):
        fallbacks.append("chat")
    for k in ("resDot", "badge", "animUpdate", "holeVis"):
        if not entity_syms.get(k):
            fallbacks.append(f"entity.{k}")
    if not entity_syms.get("baseFields"):
        fallbacks.append("entity.baseFields")
    for k in ("wbCls", "skinPath", "speciesEnum", "texLoad", "hudState", "fbPathFn"):
        if not skin_syms.get(k):
            fallbacks.append(f"skin.{k}")
    for k in (
        "input", "movLock", "sendPtr", "rateFn", "ptrNextAt", "ptrPos",
        "screenToWorld", "ptrPrevX", "ptrPrevY", "lockPkt", "lockKey",
        "ptrPkt", "ptrXKey", "ptrYKey",
    ):
        if movlock_syms.get(k) is None:
            fallbacks.append(f"movlock.{k}")
    for k in ("prop", "worldToMinimap", "tex"):
        if not minimap_syms.get(k):
            fallbacks.append(f"minimap.{k}")
    for k in (
        "readerCls", "batchFn", "ucCls", "dec1", "dec2", "netCls", "sendStaticFn",
        "rawWs", "subprotoFn", "appendTicketFn", "fluxV4UrlFn", "fluxV4Fn",
        "clientVerFn", "platformFn", "entityTypeEnum", "foodEnum", "abilEnum", "wqProp",
        "camPkt", "camXKey", "camYKey", "camZKey", "lbPkt", "createPkt", "syncPkt",
        "destroyPkt", "destroyIdKey", "batchPkt", "helloPkt", "pingPkt", "chalPkt", "chalAnsPkt",
        "chalInKey", "chalOutKey", "viewportPkt", "vpWKey", "vpHKey", "specPkt",
    ):
        if spec_syms.get(k) is None:
            fallbacks.append(f"spec.{k}")

    res = {
        "game_obj":       game_obj,
        "entity_map_cls": entity_map_cls,
        "cam":            cam_fields,
        "game":           game_props,
        "chat":           chat_syms,
        "entity":         entity_syms,
        "skin":           skin_syms,
        "movlock":        movlock_syms,
        "minimap":        minimap_syms,
        "spec":           spec_syms,
        "fallbacks":      fallbacks,
        "detection_mode": detection_mode,
    }
    res["caps"] = compute_capabilities(res)
    return res

def _absolutize_module_specifier(spec: str, base_url: str, dynamic_ctx: bool = False) -> str | None:

    base = base_url.rstrip("/") + "/"
    if spec.startswith("../packages/"):
        return base + "packages/" + spec[len("../packages/"):]
    if spec.startswith("./packages/"):
        return base + "packages/" + spec[len("./packages/"):]
    if spec.startswith("./c/"):
        return base + "c/" + spec[len("./c/"):]
    if spec.startswith("./"):
        rest = spec[2:]
        if rest and not any(ch.isspace() for ch in rest) and (rest.endswith(".js") or rest.endswith(".css")):
            return base + "c/" + rest
    if dynamic_ctx:
        m_ext = re.match(r'^chrome-extension://[a-z0-9]+/([A-Za-z0-9_\-]+\.js)$', spec)
        if m_ext:
            return base + "c/" + m_ext.group(1)
    return None

_STRING_LIT_RE = re.compile(r'"(?:\\.|[^"\\\r\n])*"|\'(?:\\.|[^\'\\\r\n])*\'')

def _scan_js_string_literal(src: str, pos: int, n: int) -> tuple[int, str]:

    m = _STRING_LIT_RE.match(src, pos)
    if m:
        end = m.end()
        return end, src[pos + 1 : end - 1]
    q = src[pos]
    j = pos + 1
    while j < n:
        c = src[j]
        if c == "\\":
            j += 2
        elif c == q:
            return j + 1, src[pos + 1 : j]
        else:
            j += 1
    return n, src[pos + 1 :]

def _scan_static_template_literal(src: str, pos: int, n: int) -> tuple[int, str | None]:

    j = pos + 1
    has_expr = False
    expr_brace_depth = 0
    in_expr = False
    while j < n:
        c = src[j]
        if not in_expr:
            if c == "\\":
                j += 2
                continue
            if c == "`":
                return j + 1, None if has_expr else src[pos + 1 : j]
            if c == "$" and j + 1 < n and src[j + 1] == "{":
                has_expr = True
                in_expr = True
                expr_brace_depth = 1
                j += 2
                continue
            j += 1
        else:
            if c in ('"', "'"):
                j, _ = _scan_js_string_literal(src, j, n)
                continue
            if c == "`":
                j, _ = _scan_static_template_literal(src, j, n)
                continue
            if c == "{":
                expr_brace_depth += 1
            elif c == "}":
                expr_brace_depth -= 1
                if expr_brace_depth == 0:
                    in_expr = False
            j += 1
    return n, None

def _rewrite_array_literal_specs(src: str, arr_start: int, base_url: str) -> tuple[int, list[tuple[int, int, str]]]:

    n = len(src)
    edits: list[tuple[int, int, str]] = []
    i = arr_start + 1
    depth = 1
    while i < n and depth > 0:
        c = src[i]
        if c.isspace():
            i += 1
        elif c in ('"', "'"):
            end, val = _scan_js_string_literal(src, i, n)
            new_url = _absolutize_module_specifier(val, base_url, dynamic_ctx=False)
            if new_url:
                edits.append((i, end, json.dumps(new_url)))
            i = end
        elif c == "[":
            depth += 1
            i += 1
        elif c == "]":
            depth -= 1
            i += 1
        else:
            i += 1
    return i, edits

def fix_relative_imports(src: str, base_url: str = "https://mope.io/") -> tuple[str, int]:

    n = len(src)
    edits: list[tuple[int, int, str]] = []
    i = 0
    prev_can_be_regex = True
    prev_sig_char = ""

    awaiting_from_or_spec = False
    stmt_brace_depth = 0

    def _peek_non_ws(idx: int) -> int:
        while idx < n:
            if src[idx].isspace():
                idx += 1
            elif src[idx:idx + 2] == "//":
                nl = src.find("\n", idx + 2)
                idx = n if nl == -1 else nl + 1
            elif src[idx:idx + 2] == "/*":
                ec = src.find("*/", idx + 2)
                idx = n if ec == -1 else ec + 2
            else:
                break
        return idx

    while i < n:
        ch = src[i]
        if ch.isspace():
            i += 1
            continue

        if ch == "/":
            nxt = src[i + 1] if i + 1 < n else ""
            if nxt == "/":
                nl = src.find("\n", i + 2)
                i = n if nl == -1 else nl + 1
                continue
            if nxt == "*":
                ec = src.find("*/", i + 2)
                i = n if ec == -1 else ec + 2
                continue
            if prev_can_be_regex:
                i = _skip_js_regex(src, i, n)
                prev_can_be_regex = False
                prev_sig_char = "/"
                continue
            prev_can_be_regex = True
            prev_sig_char = "/"
            i += 1
            continue

        if ch in ('"', "'"):
            end, val = _scan_js_string_literal(src, i, n)
            if awaiting_from_or_spec:
                new_url = _absolutize_module_specifier(val, base_url, dynamic_ctx=False)
                if new_url:
                    edits.append((i, end, json.dumps(new_url)))
                awaiting_from_or_spec = False
            i = end
            prev_can_be_regex = False
            prev_sig_char = '"'
            continue

        if ch == "`":
            end, _ = _scan_static_template_literal(src, i, n)
            awaiting_from_or_spec = False
            i = end
            prev_can_be_regex = False
            prev_sig_char = "`"
            continue

        if ch.isalpha() or ch in ("_", "$"):
            start = i
            i += 1
            while i < n and (src[i].isalnum() or src[i] in ("_", "$")):
                i += 1
            word = src[start:i]
            nx = _peek_non_ws(i)
            next_ch = src[nx] if nx < n else ""

            if word == "__vite__mapDeps" and prev_sig_char != "." and next_ch == "=":
                scan_i = nx + 1
                limit = min(n, scan_i + 4096)
                paren_depth = 0
                while scan_i < limit:
                    sc = src[scan_i]
                    if sc in ('"', "'"):
                        scan_i, _ = _scan_js_string_literal(src, scan_i, n)
                        continue
                    if sc == "(":
                        paren_depth += 1
                    elif sc == ")":
                        if paren_depth == 0:
                            break
                        paren_depth -= 1
                    elif sc == ";" and paren_depth == 0:
                        break
                    elif sc == "[":
                        end_arr, arr_edits = _rewrite_array_literal_specs(src, scan_i, base_url)
                        edits.extend(arr_edits)
                        scan_i = end_arr
                        continue
                    scan_i += 1

            elif word in ("import", "export") and prev_sig_char != "." and next_ch != ":":
                if word == "import" and next_ch == "(":
                    arg_i = _peek_non_ws(nx + 1)
                    if arg_i < n and src[arg_i] in ('"', "'", "`"):
                        if src[arg_i] == "`":
                            end, val = _scan_static_template_literal(src, arg_i, n)
                        else:
                            end, val = _scan_js_string_literal(src, arg_i, n)
                        if val is not None:
                            after = _peek_non_ws(end)
                            if after < n and src[after] in (")", ","):
                                new_url = _absolutize_module_specifier(val, base_url, dynamic_ctx=True)
                                if new_url:
                                    edits.append((arg_i, end, json.dumps(new_url)))
                elif next_ch != ".":

                    awaiting_from_or_spec = True
                    stmt_brace_depth = 0
            elif awaiting_from_or_spec and word == "from" and stmt_brace_depth == 0:
                if nx < n and src[nx] in ('"', "'"):
                    end, val = _scan_js_string_literal(src, nx, n)
                    new_url = _absolutize_module_specifier(val, base_url, dynamic_ctx=False)
                    if new_url:
                        edits.append((nx, end, json.dumps(new_url)))
                    awaiting_from_or_spec = False
                    i = end
                    prev_can_be_regex = False
                    prev_sig_char = '"'
                    continue
            elif awaiting_from_or_spec and word in ("function", "class", "const", "let", "var", "async", "default") and stmt_brace_depth == 0:

                if word != "default":
                    awaiting_from_or_spec = False

            prev_can_be_regex = word in _REGEX_PREFIX_WORDS
            prev_sig_char = word[-1]
            continue

        if ch.isdigit():
            i += 1
            while i < n and (src[i].isalnum() or src[i] in (".", "_")):
                i += 1
            prev_can_be_regex = False
            prev_sig_char = "0"
            continue

        if awaiting_from_or_spec:
            if ch == "{":
                stmt_brace_depth += 1
            elif ch == "}":
                stmt_brace_depth = max(0, stmt_brace_depth - 1)
            elif ch == ";" and stmt_brace_depth == 0:
                awaiting_from_or_spec = False

        if ch in (")", "]"):
            prev_can_be_regex = False
        elif ch in ("+", "-") and i + 1 < n and src[i + 1] == ch:
            prev_can_be_regex = False
            prev_sig_char = ch
            i += 2
            continue
        else:
            prev_can_be_regex = ch in _REGEX_PREFIX_CHARS

        prev_sig_char = ch
        i += 1

    if not edits:
        return src, 0

    edits.sort(key=lambda e: e[0])
    parts: list[str] = []
    cursor = 0
    for start, end, repl in edits:
        if start < cursor:
            continue
        parts.append(src[cursor:start])
        parts.append(repl)
        cursor = end
    parts.append(src[cursor:])
    return "".join(parts), len(edits)

def validate_js_syntax(file_path: Path) -> bool:

    node = shutil.which("node")
    if not node:
        print("  [!] Node.js not found in PATH, skipping syntax validation.")
        return True

    data = file_path.read_bytes()

    proc = subprocess.run(
        [node, "--input-type=module", "--check"],
        input=data,
        capture_output=True,
    )
    if proc.returncode == 0:
        print("  Syntax validation passed successfully.")
        return True

    proc_cjs = subprocess.run([node, "-c", str(file_path)], capture_output=True, text=True)
    if proc_cjs.returncode == 0:
        print("  Syntax validation passed successfully (classic mode).")
        return True

    err = proc.stderr.decode(errors="replace").strip() or proc_cjs.stderr.strip()
    print(f"  [!] Syntax validation failed!\n{err}")
    return False

def validate_mope_runtime(
    file_path: Path,
    bundle_url: str | None = None,
    target_url: str = "https://mope.io/",
    duration: float = 5.0,
    strict: bool = False,
    expected_caps: dict[str, bool] | None = None,
) -> bool:

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("  [!] Playwright not installed — skipping Mope.io runtime validation.", flush=True)
        return not strict

    print(f"  Validating runtime through mope.io ({duration:g}s)...", flush=True)
    patched_bytes = file_path.read_bytes()
    target_clean_url = bundle_url.split("?")[0] if bundle_url else None

    injected = False
    page_errors: list[str] = []
    ignored_errors: list[str] = []
    chunk_errors: list[str] = []
    cf_blocked = False
    health: dict = {}

    NOISE_TOKENS = (
        "browsingtopics",
        "nitropay",
        "nitroad",
        "scalibur",
        "rubicon",
        "id5",
        "captify",
        "pubads",
        "arcspan",
        "googlesyndication",
        "doubleclick",
        "googletagmanager",
        "adservice",
        "adscend",
        "xsolla",
        "crazygames",
        "fundingchoices",
    )

    def _on_page_error(err) -> None:
        msg = str(err)
        stack = getattr(err, "stack", "") or ""
        combined = f"{msg}\n{stack}".lower()
        if any(tok in combined for tok in NOISE_TOKENS):
            ignored_errors.append(msg.splitlines()[0])
            return
        urls = re.findall(r'https?://[^\s)\]]+', stack)
        if urls and not any("mope.io" in u.lower() for u in urls):
            ignored_errors.append(msg.splitlines()[0])
            return
        page_errors.append(msg)

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                    "--no-sandbox",
                ],
            )
            context = browser.new_context(
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/128.0.0.0 Safari/537.36"
                ),
                viewport={"width": 1280, "height": 720},
            )

            def _handle_js(route):
                nonlocal injected
                req_url = route.request.url
                clean_url = req_url.split("?")[0]
                if injected:
                    route.continue_()
                    return
                if target_clean_url and clean_url == target_clean_url:
                    injected = True
                    route.fulfill(
                        status=200,
                        content_type="application/javascript; charset=utf-8",
                        body=patched_bytes,
                    )
                    return
                if not target_clean_url and "mope.io/" in clean_url and "/packages/" not in clean_url:
                    try:
                        resp = route.fetch()
                        if len(resp.body()) >= 50_000:
                            injected = True
                            route.fulfill(
                                status=200,
                                headers=resp.headers,
                                content_type="application/javascript; charset=utf-8",
                                body=patched_bytes,
                            )
                            return
                        route.fulfill(response=resp)
                        return
                    except Exception:
                        pass
                route.continue_()

            context.route(lambda u: urlparse(u).path.endswith(".js"), _handle_js)
            page = context.new_page()
            page.on("pageerror", _on_page_error)
            page.on(
                "response",
                lambda resp: chunk_errors.append(f"HTTP {resp.status}: {resp.url}")
                if resp.status >= 400 and ("mope.io/c/" in resp.url or "mope.io/packages/" in resp.url)
                else None,
            )

            page.goto(target_url, wait_until="domcontentloaded", timeout=20_000)

            deadline = page.wait_for_timeout
            for _ in range(60):
                try:
                    title = page.title()
                    if "just a moment" in title.lower() or page.locator("#challenge-running, #cf-challenge-running").count() > 0:
                        cf_blocked = True
                        break
                except Exception:
                    pass
                if injected:
                    try:
                        mounted = page.evaluate(
                            "() => !!document.getElementById('xeno-host')?.shadowRoot?.getElementById('xeno-gui')"
                        )
                        if mounted:
                            break
                    except Exception:
                        pass
                deadline(250)

            smoke: dict = {}
            if injected and not cf_blocked:
                page.wait_for_timeout(max(0, int(duration * 1000)))
                try:
                    health = page.evaluate(
                        """() => {
                            const host = document.getElementById('xeno-host');
                            const sr = host && host.shadowRoot;
                            let diag = null;
                            try { diag = window.__XENO_DIAG__ || null; } catch (e) {}
                            return {
                                hasHost: !!host,
                                hasShadow: !!sr,
                                hasGui: !!(sr && sr.getElementById('xeno-gui')),
                                hasFab: !!(sr && sr.getElementById('open-fab')),
                                hasStyle: !!(sr && sr.getElementById('xeno-v2-style')),
                                hasCanvas: !!document.querySelector('canvas'),
                                diag,
                            };
                        }"""
                    )
                except Exception as eval_err:
                    page_errors.append(f"DOM health check error: {eval_err}")

                if health.get("hasGui"):
                    try:
                        smoke = page.evaluate(
                            """async () => {
                                const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                                const sr = document.getElementById('xeno-host')?.shadowRoot;
                                if (!sr) return { ok: false, error: 'shadowRoot missing' };
                                const gui = sr.getElementById('xeno-gui');
                                const fab = sr.getElementById('open-fab');
                                if (!gui) return { ok: false, error: '#xeno-gui missing' };

                                for (let i = 0; i < 16; i++) {
                                    if (!gui.classList.contains('hidden')) break;
                                    if (!sr.getElementById('intro-bg') && fab && !fab.classList.contains('hidden')) {
                                        fab.click();
                                        await sleep(60);
                                        break;
                                    }
                                    await sleep(200);
                                }
                                if (gui.classList.contains('hidden')) {
                                    gui.classList.remove('hidden');
                                    gui.style.pointerEvents = 'auto';
                                }

                                const caps = (window.__XENO_DIAG__ && window.__XENO_DIAG__.caps) || {};

                                let hideWorldToggled = null;
                                const hwToggle = sr.getElementById('xeno-toggle-hideworld');
                                if (caps.hideWorld && hwToggle) {
                                    const before = hwToggle.classList.contains('on');
                                    hwToggle.click();
                                    await sleep(30);
                                    hideWorldToggled = (hwToggle.classList.contains('on') !== before);
                                    if (!hideWorldToggled) return { ok: false, error: 'Hide World toggle did not change state' };
                                }

                                let zoomChanged = null;
                                const zoomInput = sr.querySelector('#xeno-slider-zoom input.slider-input');
                                if (caps.zoom && zoomInput) {
                                    zoomInput.value = '2.1';
                                    zoomInput.dispatchEvent(new Event('input', { bubbles: true }));
                                    await sleep(30);
                                    const raw = localStorage.getItem('xeno_modpack_cfg_v2');
                                    const parsed = raw ? JSON.parse(raw) : {};
                                    zoomChanged = Math.abs((parsed.zoomLevel || 0) - 2.1) < 0.05;
                                    if (!zoomChanged) return { ok: false, error: 'Zoom slider did not persist zoomLevel=2.1' };
                                }

                                const langItems = sr.querySelectorAll('#xeno-dropdown-lang .dropdown-item');
                                const arItem = Array.from(langItems).find(el => (el.textContent || '').includes('(AR)'));
                                if (!arItem) return { ok: false, error: 'Arabic language item not found' };
                                arItem.click();
                                await sleep(30);
                                const contentArea = gui.querySelector('.content-area');
                                const rtlOk = !!(contentArea && contentArea.dir === 'rtl');
                                if (!rtlOk) return { ok: false, error: 'Arabic language did not set content-area dir=rtl' };

                                const resetBtn = sr.getElementById('xeno-btn-reset');
                                if (!resetBtn) return { ok: false, error: '#xeno-btn-reset missing' };
                                resetBtn.click();
                                await sleep(40);
                                const ltrOk = !!(contentArea && contentArea.dir === 'ltr');
                                const rawAfter = localStorage.getItem('xeno_modpack_cfg_v2');
                                const cfgAfter = rawAfter ? JSON.parse(rawAfter) : {};
                                const resetOk = ltrOk && cfgAfter.currentLang === 'en' && Math.abs((cfgAfter.zoomLevel || 0) - 1.5) < 0.05 && !cfgAfter.hideWorldEnabled;
                                if (!resetOk) {
                                    return { ok: false, error: 'Reset Defaults did not restore expected state', cfgAfter, ltrOk };
                                }
                                return { ok: true, hideWorldToggled, zoomChanged, rtlOk, resetOk };
                            }"""
                        )
                    except Exception as smoke_err:
                        smoke = {"ok": False, "error": str(smoke_err)}

            context.close()
            browser.close()
    except Exception as exc:
        msg = str(exc).splitlines()[0]
        print(f"  [!] Mope.io runtime validation skipped ({msg}).", flush=True)
        return not strict

    if not injected:
        reason = "Cloudflare challenge blocked headless browser" if cf_blocked else "main bundle was not intercepted"
        print(f"  [!] Mope.io runtime validation skipped ({reason}).", flush=True)
        return not strict

    failures: list[str] = []
    if page_errors:
        failures.extend(f"Uncaught error: {e}" for e in page_errors)
    if chunk_errors:
        failures.extend(f"Chunk load failed: {e}" for e in chunk_errors)
    if not health.get("hasHost") or not health.get("hasShadow") or not health.get("hasGui") or not health.get("hasStyle"):
        failures.append("Xeno Shadow DOM GUI failed to mount (#xeno-host / #xeno-gui missing)")

    diag = health.get("diag")
    if isinstance(diag, dict):
        if not diag.get("gameObjOk"):
            failures.append("__XENO_DIAG__.gameObjOk is false")
        if not diag.get("hasShadowHost") or not diag.get("hasShadowGui"):
            failures.append("__XENO_DIAG__ reports missing Shadow DOM host/gui")
        caps = diag.get("caps") or expected_caps or {}
        if caps.get("zoom") and (not diag.get("cameraUpdateOk") or not diag.get("cameraSizeVecOk")):
            failures.append("__XENO_DIAG__ zoom contract failed (cameraUpdateOk / cameraSizeVecOk)")
        if caps.get("entityHooks") and not diag.get("dsProtoOk"):
            failures.append("__XENO_DIAG__ entityHooks contract failed (dsProtoOk)")
        if caps.get("skin") and not diag.get("wbProtoOk"):
            failures.append("__XENO_DIAG__ skin contract failed (wbProtoOk)")
        if caps.get("chatTrans") and not diag.get("chatSendOk"):
            failures.append("__XENO_DIAG__ chatTrans contract failed (chatSendOk)")
        if caps.get("movlock") and not diag.get("movLockOk"):
            failures.append("__XENO_DIAG__ movlock contract failed (movLockOk)")
    else:
        failures.append("window.__XENO_DIAG__ not exposed")

    if not smoke.get("ok"):
        failures.append(f"GUI smoke test failed: {smoke.get('error', 'unknown error')}")

    if failures:
        print("  [!] Mope.io runtime validation failed!", flush=True)
        for line in failures:
            print(f"      {line}", flush=True)
        return False

    ignored_note = f", {len(ignored_errors)} native/ad noise ignored" if ignored_errors else ""
    print(
        f"  Mope.io runtime validation passed ({duration:g}s live check, Shadow DOM + __XENO_DIAG__ + GUI smoke OK, 0 mod errors{ignored_note}).",
        flush=True,
    )
    return True

_IMPORT_AS_RE = re.compile(r"^([A-Za-z0-9_$]+|\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*')\s+as\s+([A-Za-z0-9_$]+)$")

def _convert_static_import_clause(clause: str, spec_lit: str, opts_lit: str | None = None) -> str:
    call = f"await import({spec_lit}, {opts_lit})" if opts_lit else f"await import({spec_lit})"
    c = clause.strip()
    if not c:
        return f"{call};"
    if c.startswith("*"):
        m_ns = re.match(r"^\*\s*as\s+([A-Za-z0-9_$]+)$", c)
        if m_ns:
            return f"const {m_ns.group(1)}={call};"
        return f"{call};"

    def _conv_named(inner: str) -> list[str]:
        items: list[str] = []
        for raw_part in inner.split(","):
            p = raw_part.strip()
            if not p:
                continue
            m_as = _IMPORT_AS_RE.match(p)
            if m_as:
                k, alias = m_as.group(1), m_as.group(2)
                items.append(k if k == alias else f"{k}:{alias}")
            else:
                items.append(p)
        return items

    if c.startswith("{") and c.endswith("}"):
        items = _conv_named(c[1:-1])
        if not items:
            return f"{call};"
        return "const{" + ",".join(items) + "}=" + call + ";"
    m_def_ns = re.match(r"^([A-Za-z0-9_$]+)\s*,\s*\*\s*as\s+([A-Za-z0-9_$]+)$", c)
    if m_def_ns:
        d_id, ns_id = m_def_ns.group(1), m_def_ns.group(2)
        return f"const {ns_id}={call},{d_id}={ns_id}.default;"
    m_def_named = re.match(r"^([A-Za-z0-9_$]+)\s*,\s*\{(.*)\}$", c, flags=re.S)
    if m_def_named:
        d_id, inner = m_def_named.group(1), m_def_named.group(2)
        items = [f"default:{d_id}"] + _conv_named(inner)
        return "const{" + ",".join(items) + "}=" + call + ";"
    if re.match(r"^[A-Za-z0-9_$]+$", c):
        return f"const{{default:{c}}}={call};"
    return f"{call};"

def _rewrite_top_level_esm_imports(src: str) -> tuple[str, list[str]]:
    n = len(src)
    i = 0
    prev_can_be_regex = True
    prev_sig_char = ""
    brace_depth = 0
    paren_depth = 0
    bracket_depth = 0
    tpl_depths: list[int] = []
    in_template = False
    removals: list[tuple[int, int]] = []
    converted: list[str] = []

    def _peek_non_ws(idx: int) -> int:
        while idx < n:
            if src[idx].isspace():
                idx += 1
            elif src[idx:idx + 2] == "//":
                nl = src.find("\n", idx + 2)
                idx = n if nl == -1 else nl + 1
            elif src[idx:idx + 2] == "/*":
                ec = src.find("*/", idx + 2)
                idx = n if ec == -1 else ec + 2
            else:
                break
        return idx

    while i < n:
        ch = src[i]
        if in_template:
            if ch == "\\":
                i += 2
                continue
            if ch == "`":
                in_template = False
                prev_can_be_regex = False
                prev_sig_char = "`"
                i += 1
                continue
            if ch == "$" and i + 1 < n and src[i + 1] == "{":
                in_template = False
                brace_depth += 1
                tpl_depths.append(brace_depth)
                prev_can_be_regex = True
                prev_sig_char = "{"
                i += 2
                continue
            i += 1
            continue
        if ch.isspace():
            i += 1
            continue
        if ch == "/":
            nxt = src[i + 1] if i + 1 < n else ""
            if nxt == "/":
                nl = src.find("\n", i + 2)
                i = n if nl == -1 else nl + 1
                continue
            if nxt == "*":
                ec = src.find("*/", i + 2)
                i = n if ec == -1 else ec + 2
                continue
            if prev_can_be_regex:
                i = _skip_js_regex(src, i, n)
                prev_can_be_regex = False
                prev_sig_char = "/"
                continue
            prev_can_be_regex = True
            prev_sig_char = "/"
            i += 1
            continue
        if ch in ('"', "'"):
            i, _ = _scan_js_string_literal(src, i, n)
            prev_can_be_regex = False
            prev_sig_char = '"'
            continue
        if ch == "`":
            in_template = True
            i += 1
            continue
        if ch == "{":
            brace_depth += 1
            prev_can_be_regex = True
            prev_sig_char = "{"
            i += 1
            continue
        if ch == "}":
            if tpl_depths and brace_depth == tpl_depths[-1]:
                tpl_depths.pop()
                brace_depth -= 1
                in_template = True
                i += 1
                continue
            brace_depth = max(0, brace_depth - 1)
            prev_can_be_regex = False
            prev_sig_char = "}"
            i += 1
            continue
        if ch == "(":
            paren_depth += 1
            prev_can_be_regex = True
            prev_sig_char = "("
            i += 1
            continue
        if ch == ")":
            paren_depth = max(0, paren_depth - 1)
            prev_can_be_regex = False
            prev_sig_char = ")"
            i += 1
            continue
        if ch == "[":
            bracket_depth += 1
            prev_can_be_regex = True
            prev_sig_char = "["
            i += 1
            continue
        if ch == "]":
            bracket_depth = max(0, bracket_depth - 1)
            prev_can_be_regex = False
            prev_sig_char = "]"
            i += 1
            continue

        if ch.isalpha() or ch in ("_", "$"):
            start = i
            i += 1
            while i < n and (src[i].isalnum() or src[i] in ("_", "$")):
                i += 1
            word = src[start:i]
            nx = _peek_non_ws(i)
            next_ch = src[nx] if nx < n else ""
            if (
                word == "import"
                and brace_depth == 0
                and paren_depth == 0
                and bracket_depth == 0
                and prev_sig_char != "."
                and next_ch not in ("(", ".", ":")
            ):
                if next_ch in ('"', "'"):
                    spec_end, _ = _scan_js_string_literal(src, nx, n)
                    spec_lit = src[nx:spec_end]
                    opts_lit = None
                    j = _peek_non_ws(spec_end)
                    if src[j:j + 4] == "with" or src[j:j + 6] == "assert":
                        kw_end = j + (4 if src[j:j + 4] == "with" else 6)
                        ob = _peek_non_ws(kw_end)
                        if ob < n and src[ob] == "{":
                            blk = _extract_braced_block(src, ob)
                            if blk:
                                opts_lit = "{with:" + blk + "}" if src[j:j + 4] == "with" else "{assert:" + blk + "}"
                                j = _peek_non_ws(ob + len(blk))
                    stmt_end = j + 1 if j < n and src[j] == ";" else j
                    removals.append((start, stmt_end))
                    converted.append(_convert_static_import_clause("", spec_lit, opts_lit))
                    i = stmt_end
                    prev_can_be_regex = True
                    prev_sig_char = ";"
                    continue
                j = nx
                clause_start = j
                from_pos = -1
                b_d = 0
                while j < n:
                    sc = src[j]
                    if sc in ('"', "'"):
                        j, _ = _scan_js_string_literal(src, j, n)
                        continue
                    if sc == "{":
                        b_d += 1
                        j += 1
                        continue
                    if sc == "}":
                        b_d = max(0, b_d - 1)
                        j += 1
                        continue
                    if sc == ";" and b_d == 0:
                        break
                    if b_d == 0 and (sc.isalpha() or sc in ("_", "$")):
                        ws = j
                        j += 1
                        while j < n and (src[j].isalnum() or src[j] in ("_", "$")):
                            j += 1
                        if src[ws:j] == "from":
                            from_pos = ws
                            break
                        continue
                    j += 1
                if from_pos != -1:
                    clause = src[clause_start:from_pos]
                    spec_pos = _peek_non_ws(from_pos + 4)
                    if spec_pos < n and src[spec_pos] in ('"', "'"):
                        spec_end, _ = _scan_js_string_literal(src, spec_pos, n)
                        spec_lit = src[spec_pos:spec_end]
                        opts_lit = None
                        k = _peek_non_ws(spec_end)
                        if src[k:k + 4] == "with" or src[k:k + 6] == "assert":
                            kw_end = k + (4 if src[k:k + 4] == "with" else 6)
                            ob = _peek_non_ws(kw_end)
                            if ob < n and src[ob] == "{":
                                blk = _extract_braced_block(src, ob)
                                if blk:
                                    opts_lit = "{with:" + blk + "}" if src[k:k + 4] == "with" else "{assert:" + blk + "}"
                                    k = _peek_non_ws(ob + len(blk))
                        stmt_end = k + 1 if k < n and src[k] == ";" else k
                        removals.append((start, stmt_end))
                        converted.append(_convert_static_import_clause(clause, spec_lit, opts_lit))
                        i = stmt_end
                        prev_can_be_regex = True
                        prev_sig_char = ";"
                        continue
            prev_can_be_regex = word in _REGEX_PREFIX_WORDS
            prev_sig_char = word[-1]
            continue

        if ch.isdigit():
            i += 1
            while i < n and (src[i].isalnum() or src[i] in (".", "_")):
                i += 1
            prev_can_be_regex = False
            prev_sig_char = "0"
            continue
        if ch in ("+", "-") and i + 1 < n and src[i + 1] == ch:
            prev_can_be_regex = False
            prev_sig_char = ch
            i += 2
            continue
        prev_can_be_regex = ch in _REGEX_PREFIX_CHARS
        prev_sig_char = ch
        i += 1

    if not removals:
        return src, []
    parts: list[str] = []
    cur = 0
    for rs, re_pos in removals:
        parts.append(src[cur:rs])
        cur = re_pos
    parts.append(src[cur:])
    stripped_src = "".join(parts).lstrip("\r\n")
    return stripped_src, converted

def inject(
    src: str,
    allow_missing: bool = False,
    report_out: dict | None = None,
    extra_chunks: list[str] | None = None,
    strict_anchors: bool = False,
    quiet_report: bool = False,
    mod_version: str | None = None,
) -> str:
    if not quiet_report:
        print("=== AUTO-DETECT REPORT ===")

    marker_idx = src.rfind(MOD_START_MARKER)
    if marker_idx != -1:
        if not quiet_report:
            print(f"  Idempotency: removed prior mod payload at offset {marker_idx}.")
        src = src[:marker_idx]
    pre_s = src.find(PRE_ADBLOCK_START_MARKER)
    pre_e = src.find(PRE_ADBLOCK_END_MARKER)
    if pre_s != -1 and pre_e != -1 and pre_e > pre_s:
        after_pre = src[pre_e + len(PRE_ADBLOCK_END_MARKER):].lstrip("\r\n")
        src = src[:pre_s] + after_pre

    src, import_count = fix_relative_imports(src)
    if not quiet_report:
        if import_count > 0:
            print(f"  Vite relative imports: Patched {import_count} paths -> absolute mope.io URLs.")
        else:
            print("  Vite relative imports: None found - assuming already absolute.")

    syms = detect_symbols(src, extra_chunks=extra_chunks)
    g = syms["game_obj"]
    ds = syms["entity_map_cls"]
    cam = syms["cam"]
    gp = syms["game"]
    ent = syms["entity"]
    skin = syms["skin"]
    ml = syms["movlock"]
    mm = syms["minimap"]
    sp = syms["spec"]
    fb = syms["fallbacks"]
    caps = syms.get("caps") or compute_capabilities(syms)
    detection_mode = syms.get("detection_mode") or "regex"
    degraded_caps = [k for k, v in caps.items() if not v]

    spec_cfg = {
        k: sp.get(k) for k in (
            "sendStaticFn", "wqProp",
            "camPkt", "camXKey", "camYKey", "camZKey",
            "lbPkt", "createPkt", "syncPkt", "destroyPkt", "destroyIdKey",
            "batchPkt", "helloPkt", "pingPkt", "pongPkt", "chalPkt", "chalAnsPkt", "chalInKey", "chalOutKey",
            "viewportPkt", "vpWKey", "vpHKey", "specPkt", "leaveSpecPkt",
        )
    }

    if report_out is not None:
        report_out.clear()
        report_out.update({
            "idempotency_stripped": marker_idx != -1,
            "idempotency_offset": marker_idx if marker_idx != -1 else None,
            "import_rewrites": import_count,
            "detection_mode": detection_mode,
            "extra_chunks_count": len(extra_chunks or []),
            "caps": caps,
            "degraded_caps": degraded_caps,
            "symbols": {
                "game_obj": g,
                "entity_map_cls": ds,
                "cam": cam,
                "game": gp,
                "chat": syms["chat"],
                "entity": {
                    "resDot": ent["resDot"],
                    "badge": ent["badge"],
                    "animUpdate": ent["animUpdate"],
                    "holeVis": ent["holeVis"],
                    "divingAlphaGetter": ent["divingAlphaGetter"],
                    "entTick": ent["entTick"],
                    "speedProp": ent["speedProp"],
                    "boostingProp": ent["boostingProp"],
                    "lowResProp": ent["lowResProp"],
                    "hpHeightProp": ent["hpHeightProp"],
                    "roundRectFn": ent["roundRectFn"],
                    "p1BitesProp": ent["p1BitesProp"],
                    "p2BitesProp": ent["p2BitesProp"],
                    "inViewFn": ent.get("inViewFn"),
                    "hideBaseProp": ent.get("hideBaseProp"),
                    "fxVisFn": ent.get("fxVisFn"),
                    "gfxArr": ent.get("gfxArr"),
                    "setOwnerPosFn": ent.get("setOwnerPosFn"),
                    "baseFieldsCount": len(ent["baseFields"]),
                },
                "skin": skin,
                "movlock": ml,
                "minimap": mm,
                "spec": sp,
            },
            "fallbacks": list(fb),
            "ok": len(fb) == 0,
        })

    if not quiet_report:
        caps_str = "  ".join(f"{k}={'OK' if v else 'OFF'}" for k, v in caps.items())
        print(f"  Detection mode: {detection_mode}  (extra_chunks={len(extra_chunks or [])})")
        print(f"  Capabilities:   {caps_str}")
        print(f"  Game object:    '{g}'")
        print(f"  Entity map cls: '{ds}'")
        print(f"  Camera fields:  sizeVec={cam['sizeVec']}  left={cam['left']}  right={cam['right']}  top={cam['top']}  bottom={cam['bottom']}")
        print(
            f"  Game props:     camera={gp['camera']}  loop={gp['loop']}  loopRafCb={gp.get('loopRafCb')}  map={gp['map']}  "
            f"settings={gp['settings']}  network={gp['network']}  player={gp['player']}  "
            f"config={gp['config']}  playerId={gp['playerId']}  setPlayer={gp['setPlayer']}  minimap={gp.get('minimap')}  resProp={gp.get('resProp')}"
        )
        print(f"  Chat codec:     sendFn={syms['chat']['sendFn']}  pkt={syms['chat']['pkt']}  key={syms['chat']['key']}")
        print(
            f"  Entity fields:  resDot={ent['resDot']}  badge={ent['badge']}  animUpdate={ent['animUpdate']}  "
            f"holeVis={ent['holeVis']}  diveAlpha={ent.get('divingAlphaGetter')}  entTick={ent.get('entTick')}  "
            f"spd={ent.get('speedProp')}  boost={ent.get('boostingProp')}  lowRes={ent.get('lowResProp')}  "
            f"hpH={ent.get('hpHeightProp')}  rrFn={ent.get('roundRectFn')}  bites=({ent.get('p1BitesProp')},{ent.get('p2BitesProp')})  "
            f"inView={ent.get('inViewFn')}  hideBase={ent.get('hideBaseProp')}  fxVis={ent.get('fxVisFn')}  gfxArr={ent.get('gfxArr')}  baseFields={len(ent['baseFields'])}"
        )
        print(
            f"  Skin engine:    wbCls={skin['wbCls']}  skinPath={skin['skinPath']}  "
            f"speciesEnum={skin['speciesEnum']}  texLoad={skin['texLoad']}  "
            f"hudState={skin['hudState']}  fbPathFn={skin['fbPathFn']}"
        )
        print(
            f"  Movement lock:  input={ml['input']}  movLock={ml['movLock']}  sendPtr={ml['sendPtr']}  "
            f"rateFn={ml['rateFn']}  ptrNextAt={ml['ptrNextAt']}  ptrPos={ml['ptrPos']}  "
            f"screenToWorld={ml['screenToWorld']}  ptrPrevX={ml['ptrPrevX']}  ptrPrevY={ml['ptrPrevY']}  "
            f"lockPkt={ml['lockPkt']}  lockKey={ml['lockKey']}  ptrPkt={ml['ptrPkt']}  "
            f"ptrXKey={ml['ptrXKey']}  ptrYKey={ml['ptrYKey']}"
        )
        print(
            f"  Minimap & Spec: prop={mm['prop']}  w2m={mm['worldToMinimap']}  tex={mm['tex']}  "
            f"reader={sp['readerCls']}  batch={sp['batchFn']}  uc={sp['ucCls']}  jd={sp.get('jdCls')}  netCls={sp['netCls']}  "
            f"rawWs={sp['rawWs']}  screen={sp.get('screenState')}  pkts=(cam={sp['camPkt']},lb={sp['lbPkt']},cr={sp['createPkt']},sy={sp['syncPkt']},ds={sp['destroyPkt']},sp={sp['specPkt']})"
        )

    if not g:
        if not quiet_report:
            print("  MISSING CORE ANCHOR: game_obj")
            print("==========================")
        if not allow_missing:
            raise RuntimeError("Auto-detection missed core game_obj anchor (pass --allow-missing to override)")
    elif fb:
        if not quiet_report:
            print(f"  MISSING ANCHORS: {', '.join(fb)}")
            if degraded_caps:
                print(f"  DEGRADED CAPABILITIES: {', '.join(degraded_caps)}")
            print("==========================")
        if strict_anchors and not allow_missing:
            raise RuntimeError(f"Auto-detection missed anchors: {', '.join(fb)} (pass --allow-missing to override)")
        if not quiet_report:
            print(
                f"  [!] Warning: continuing with degraded capabilities ({', '.join(degraded_caps) or 'none'})."
            )
    elif not quiet_report:
        print("  OK all critical fields passed.")
        print("==========================")

    ent_cfg = {k: v for k, v in ent.items() if k != "netCls"}
    cfg_json = json.dumps(
        {
            "cam": cam,
            "game": gp,
            "chat": syms["chat"],
            "entity": ent_cfg,
            "skin": {"skinPath": skin["skinPath"], "fbPathFn": skin["fbPathFn"], "skinUnloadFn": skin.get("skinUnloadFn")},
            "movlock": ml,
            "minimap": mm,
            "spec": spec_cfg,
            "caps": caps,
        },
        separators=(",", ":"),
    )

    g_expr = f"(typeof {g}!=='undefined'?{g}:null)" if g else "null"
    ds_expr = f"(typeof {ds}!=='undefined'?{ds}:null)" if ds else "null"
    wb_expr = f"typeof {skin['wbCls']}!=='undefined'?{skin['wbCls']}:null" if skin["wbCls"] else "null"
    sp_expr = f"typeof {skin['speciesEnum']}!=='undefined'?{skin['speciesEnum']}:null" if skin["speciesEnum"] else "null"
    tex_expr = f"typeof {skin['texLoad']}==='function'?{skin['texLoad']}:null" if skin["texLoad"] else "null"
    hud_expr = f"typeof {skin['hudState']}!=='undefined'?{skin['hudState']}:null" if skin["hudState"] else "null"
    net_expr = f"typeof {ent['netCls']}!=='undefined'?{ent['netCls']}:null" if ent.get("netCls") else "null"

    def _ref(name: str | None) -> str:
        return f"typeof {name}!=='undefined'?{name}:null" if name else "null"

    spec_refs_js = (
        f"{{Reader:{_ref(sp['readerCls'])},Batch:{_ref(sp['batchFn'])},Uc:{_ref(sp['ucCls'])},Jd:{_ref(sp['jdCls'])},"
        f"Dec1:{_ref(sp['dec1'])},Dec2:{_ref(sp['dec2'])},Enc:{_ref(sp['enc'])},"
        f"NetCls:{_ref(sp['netCls'])},RawWS:{_ref(sp['rawWs'])},subproto:{_ref(sp['subprotoFn'])},"
        f"appendTicket:{_ref(sp['appendTicketFn'])},fluxV4Url:{_ref(sp['fluxV4UrlFn'])},"
        f"fluxV4:{_ref(sp['fluxV4Fn'])},clientVer:{_ref(sp['clientVerFn'])},"
        f"platform:{_ref(sp['platformFn'])},vid:{_ref(sp['vidFn'])},turnstile:{_ref(sp['turnstileFn'])},"
        f"entTypes:{_ref(sp['entityTypeEnum'])},foodEnum:{_ref(sp['foodEnum'])},abilEnum:{_ref(sp['abilEnum'])},screenState:{_ref(sp.get('screenState'))},xpGainCls:{_ref(sp.get('xpGainCls'))}}}"
    )

    effective_version = (mod_version or XENO_MOD_VERSION).strip() or XENO_MOD_VERSION
    mod_body = (
        XENO_MOD_BODY
        .replace("__XENO_PRE_ADBLOCK__", _XENO_ADBLOCK_PREINIT_JS)
        .replace("__XENO_VERSION__", effective_version)
        .replace("__XENO_MENU_LOGO_URI__", XENO_MENU_LOGO_URI)
        .replace("__XENO_GUI_CSS__", json.dumps(_XENO_GUI_CSS))
        .replace("__XENO_GUI_HTML__", json.dumps(_XENO_GUI_HTML))
    )
    payload = (
        f"\n{MOD_START_MARKER}\n"
        f"(function(__XENO_GAME__,__XENO_DS__,__XENO_SYM__,__XENO_SKIN__,__XENO_SPEC__){{\n"
        f"{mod_body}\n"
        f"}})"
        f"({g_expr},"
        f"{ds_expr},"
        f"{cfg_json},"
        f"{{wb:{wb_expr},species:{sp_expr},texLoad:{tex_expr},hud:{hud_expr},netCls:{net_expr}}},"
        f"{spec_refs_js});\n"
        f"{MOD_END_MARKER}\n"
    )

    src_clean = src.rstrip()
    src_body, hoisted_imports = _rewrite_top_level_esm_imports(src_clean)
    tex_fn = skin.get("texLoad")
    if tex_fn:
        m_tl = re.search(rf'(?:async\s+)?function\s+{re.escape(tex_fn)}\s*\([^)]*\)\s*\{{', src_body)
        if m_tl:
            tl_start = m_tl.end() - 1
            tl_block = _extract_braced_block(src_body, tl_start)
            if tl_block:
                patched_tl = re.sub(r'(?<![.\w$])console\.(?:error|warn)\(', '(()=>{})(', tl_block)
                if patched_tl != tl_block:
                    src_body = src_body[:tl_start] + patched_tl + src_body[tl_start + len(tl_block):]
    src_body = re.sub(r'(?<![.\w$])console\.(?:error|warn)\(([^()]{0,120}Texture Loader[^()]{0,160})\)', '(void 0)', src_body)
    head_await = "".join(hoisted_imports)
    if head_await and not src_body.startswith("\n"):
        head_await += "\n"
    src_clean = (
        f"{PRE_ADBLOCK_START_MARKER}\n"
        f"{_XENO_ADBLOCK_PREINIT_JS}\n"
        f"{PRE_ADBLOCK_END_MARKER}\n"
        f"{head_await}"
        + src_body
    )
    sep = "" if src_clean.endswith(";") else ";"
    return src_clean + sep + "\n" + payload

def _write_json_report(report_path: str | None, report: dict) -> None:
    if not report_path:
        return
    p = Path(report_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(p)

def _load_extra_chunks(chunks_dir: str | None, extra_chunk_paths: list[str] | None) -> list[str]:
    texts: list[str] = []
    seen: set[Path] = set()
    if chunks_dir:
        d = Path(chunks_dir)
        if d.is_dir():
            for p in sorted(d.glob("*.js")):
                rp = p.resolve()
                if rp not in seen:
                    seen.add(rp)
                    texts.append(p.read_text(encoding="utf-8", errors="ignore"))
    for raw in extra_chunk_paths or []:
        p = Path(raw)
        if p.is_file():
            rp = p.resolve()
            if rp not in seen:
                seen.add(rp)
                texts.append(p.read_text(encoding="utf-8", errors="ignore"))
    return texts

def _run_corpus(corpus_dir: Path, strict_anchors: bool = False, allow_missing: bool = False) -> int:

    if not corpus_dir.is_dir():
        print(f"[!] Corpus directory not found: {corpus_dir}")
        return 1

    bundles = sorted(p for p in corpus_dir.glob("*/original.js") if p.is_file())
    if not bundles:
        bundles = sorted(p for p in corpus_dir.glob("*.js") if p.is_file())
    if not bundles:
        print(f"[!] No bundles found in corpus directory: {corpus_dir}")
        return 1

    print(f"=== CORPUS REGRESSION ({len(bundles)} bundle(s) in {corpus_dir}) ===")
    failures = 0
    for bpath in bundles:
        label = bpath.parent.name if bpath.name == "original.js" else bpath.name
        chunks_dir = bpath.parent / "chunks"
        extra_chunks = _load_extra_chunks(str(chunks_dir) if chunks_dir.is_dir() else None, None)
        src = bpath.read_text(encoding="utf-8", errors="ignore")
        rep: dict = {}
        tmp_path: Path | None = None
        try:
            out = inject(
                src,
                allow_missing=allow_missing,
                report_out=rep,
                extra_chunks=extra_chunks,
                strict_anchors=strict_anchors,
                quiet_report=True,
            )
            fd, tmp_name = tempfile.mkstemp(prefix="xeno_corpus_", suffix=".js")
            os.close(fd)
            tmp_path = Path(tmp_name)
            tmp_path.write_text(out, encoding="utf-8")
            syn_ok = validate_js_syntax(tmp_path)
            if not syn_ok:
                failures += 1
            mode = rep.get("detection_mode", "?")
            fb = rep.get("fallbacks") or []
            deg = rep.get("degraded_caps") or []
            status = "PASS" if syn_ok else "SYNTAX_FAIL"
            print(
                f"  [{status}] {label:<36} mode={mode:<9} chunks={len(extra_chunks)} "
                f"fallbacks={len(fb)} degraded={','.join(deg) or 'none'}"
            )
        except Exception as exc:
            failures += 1
            print(f"  [FAIL] {label:<36} error={exc}")
        finally:
            if tmp_path is not None:
                tmp_path.unlink(missing_ok=True)

    print(f"=== CORPUS SUMMARY: {len(bundles) - failures}/{len(bundles)} passed ===")
    return 0 if failures == 0 else 1

def main():
    ap = argparse.ArgumentParser(description="Auto-port Xeno client into mope.io — AST + shadow tier")
    ap.add_argument("script", nargs="?", help="path to new client .js")
    ap.add_argument("-o", "--output", help="output path (default: <name>_with_mod.js)")
    ap.add_argument("--bundle-url", help="exact mope.io bundle URL to intercept during live runtime validation")
    ap.add_argument("--chunks-dir", help="directory of auxiliary /c/*.js chunks for multi-chunk symbol resolution")
    ap.add_argument("--extra-chunk", action="append", default=[], help="path to an auxiliary chunk .js file (repeatable)")
    ap.add_argument("--runtime-seconds", type=float, default=5.0, help="seconds to monitor live mope.io runtime (default: 5)")
    ap.add_argument("--skip-runtime", action="store_true", help="skip live mope.io browser runtime validation")
    ap.add_argument("--strict-runtime", action="store_true", help="fail if runtime validation cannot run (e.g. missing Playwright or Cloudflare)")
    ap.add_argument("--strict-anchors", action="store_true", help="abort if any non-core anchor is missing instead of degrading capability")
    ap.add_argument("--allow-missing", action="store_true", help="continue writing output even if core/strict anchors are missing")
    ap.add_argument("--quiet-report", action="store_true", help="suppress verbose console AUTO-DETECT REPORT block (still writes --json-report)")
    ap.add_argument("--json-report", help="write structured detection and validation report as JSON")
    ap.add_argument("--version", default=XENO_MOD_VERSION, help="Xeno modpack version string to embed in output")
    ap.add_argument("--corpus", help="run offline regression suite over <dir>/*/original.js and exit")
    args = ap.parse_args()

    if args.corpus:
        sys.exit(_run_corpus(Path(args.corpus), strict_anchors=args.strict_anchors, allow_missing=args.allow_missing))

    if not args.script:
        ap.error("script is required unless --corpus is provided")

    extra_chunks = _load_extra_chunks(args.chunks_dir, args.extra_chunk)
    src = Path(args.script).read_text(encoding="utf-8", errors="ignore")
    report: dict = {}
    try:
        out = inject(
            src,
            allow_missing=args.allow_missing,
            report_out=report,
            extra_chunks=extra_chunks,
            strict_anchors=args.strict_anchors,
            quiet_report=args.quiet_report,
            mod_version=args.version,
        )
    except RuntimeError as exc:
        report["error"] = str(exc)
        _write_json_report(args.json_report, report)
        print(f"\n[!] Aborting: {exc}")
        sys.exit(1)

    if args.output:
        out_p = Path(args.output)
    else:
        out_p = Path(args.script).with_name(Path(args.script).stem + "_with_mod.js")

    out_p.parent.mkdir(parents=True, exist_ok=True)
    out_p.write_text(out, encoding="utf-8")
    report["output_path"] = str(out_p)
    report["output_bytes"] = out_p.stat().st_size

    syntax_ok = validate_js_syntax(out_p)
    report["syntax_ok"] = syntax_ok
    if not syntax_ok:
        report["error"] = "Syntax validation failed"
        _write_json_report(args.json_report, report)
        print("\n[!] Aborting: Generated JS file contains syntax errors. File kept for debugging.")
        sys.exit(1)

    if not args.skip_runtime:
        try:
            runtime_ok = validate_mope_runtime(
                out_p,
                bundle_url=args.bundle_url,
                duration=args.runtime_seconds,
                strict=args.strict_runtime,
                expected_caps=report.get("caps"),
            )
        except Exception as exc:
            report["runtime_ok"] = False
            report["error"] = f"Runtime validation exception: {exc}"
            _write_json_report(args.json_report, report)
            print(f"\n[!] Aborting: Runtime validation exception: {exc}")
            sys.exit(1)
        report["runtime_ok"] = runtime_ok
        if not runtime_ok:
            report["error"] = "Runtime validation failed"
            _write_json_report(args.json_report, report)
            print("\n[!] Aborting: Live mope.io runtime validation failed. File kept for debugging.")
            sys.exit(1)
    else:
        report["runtime_ok"] = None

    _write_json_report(args.json_report, report)
    print(f"\nWritten: {out_p}")
    print("Mod initialized. Hotkeys handled via GUI in-game.")

if __name__ == "__main__":
    main()
