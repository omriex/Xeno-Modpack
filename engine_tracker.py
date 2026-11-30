#!/usr/bin/env python3
import argparse
import base64
import hashlib
import json
import os
import queue
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zlib
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

TARGET_URL = "https://mope.io/"
BASE_DIR = Path(__file__).parent
ASSETS_DIR = (BASE_DIR / "xeno_port") if (BASE_DIR / "xeno_port").is_dir() else BASE_DIR
STORAGE_DIR = BASE_DIR / "mope_scripts"
CHECK_INTERVAL_SECONDS = 600
REQUEST_TIMEOUT = 30

AUTO_PORT_SCRIPT = BASE_DIR / "engine_port.py"
FULL_JS = BASE_DIR / "mope_full.js"
VERSION_FILE = BASE_DIR / "version.json"
EXTENSION_DIR = BASE_DIR / "extension"
PAGE_CACHE_FILE = STORAGE_DIR / "_page_cache.json"
LAST_REPORT_FILE = STORAGE_DIR / "_last_report.json"
EXTENSION_STATE_FILE = STORAGE_DIR / "_extension_state.json"
DEPLOY_STATE_FILE = STORAGE_DIR / "_last_deploy.json"

GITHUB_OWNER = os.environ.get("XENO_GITHUB_OWNER", "omriex").strip() or "omriex"
GITHUB_REPO = os.environ.get("XENO_GITHUB_REPO", "Xeno-Modpack").strip() or "Xeno-Modpack"
GITHUB_BRANCH = os.environ.get("XENO_GITHUB_BRANCH", "main").strip() or "main"

EXTENSION_PREFIX = "Xeno Modpack"
DEFAULT_BASE_VERSION = "8.2"
DEFAULT_MOPE_MATCHES = [
    "https://mope.io/*",
    "https://www.mope.io/*",
    "https://v2.mope.io/*",
    "https://beta-us.mope.io/*",
]

AUTO_PORT_TIMEOUT = 900
AUTO_PORT_STATUS_SECONDS = 15

DISCORD_WEBHOOK_URL = (
    os.environ.get("DISCORD_WEBHOOK_URL")
    or os.environ.get("XENO_WEBHOOK_URL")
    or ""
).strip()
XENO_TG_BOT_TOKEN = os.environ.get("XENO_TG_BOT_TOKEN", "").strip()
XENO_TG_CHAT_ID = os.environ.get("XENO_TG_CHAT_ID", "").strip()

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/128.0.0.0 Safari/537.36"
    ),
    "Accept": (
        "text/html,application/xhtml+xml,application/xml;q=0.9,"
        "image/avif,image/webp,image/apng,*/*;q=0.8"
    ),
    "Accept-Language": "en-US,en;q=0.9",
    "Cache-Control": "max-age=0",
}

HTTP_SESSION = requests.Session()
HTTP_SESSION.headers.update(HEADERS)

def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()

def ensure_storage() -> None:
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)

def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def script_out_dir(filename: str) -> Path:
    return STORAGE_DIR / Path(filename).stem

def _write_bytes_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)

def _write_text_atomic(path: Path, text: str) -> None:
    _write_bytes_atomic(path, text.encode("utf-8"))

def _write_json_atomic(path: Path, payload: dict | list) -> None:
    _write_text_atomic(path, json.dumps(payload, ensure_ascii=False, indent=2))

def _load_json_safe(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None

def _engine_port_sha256() -> str | None:
    if not AUTO_PORT_SCRIPT.exists():
        return None
    h = hashlib.sha256()
    h.update(AUTO_PORT_SCRIPT.read_bytes())
    asset_names = (
        "ast_detect.mjs",
        "mod_body.js",
        "pre_adblock.js",
        "gui.html",
        "gui.css",
        "menu_logo.png",
    )
    if ASSETS_DIR.is_dir():
        for name in asset_names:
            p = ASSETS_DIR / name
            if p.is_file():
                h.update(p.name.encode("utf-8"))
                h.update(p.read_bytes())
    return h.hexdigest()

def inspect_cached_bundle(filename: str) -> str:

    out_dir = script_out_dir(filename)
    orig_js = out_dir / "original.js"
    meta_file = out_dir / "_meta.json"

    if not orig_js.exists() or orig_js.stat().st_size == 0:
        if out_dir.exists() and not meta_file.exists():
            print(f"    [!] Corrupted/incomplete dir for {filename}. Cleaning up for retry...")
            shutil.rmtree(out_dir, ignore_errors=True)
        return "download"

    if not meta_file.exists():
        print(f"    [!] Missing _meta.json for {filename} — preserving {orig_js.name} and re-patching.")
        return "repatch"

    try:
        meta = json.loads(meta_file.read_text(encoding="utf-8"))
        current_ep_sha = _engine_port_sha256()
        cached_ep_sha  = meta.get("engine_port_sha256")
        status = meta.get("status", "ok")

        if status == "patch_failed":
            if current_ep_sha and current_ep_sha != cached_ep_sha:
                print(f"    [!] engine_port.py updated since failed patch for {filename} — preserving {orig_js.name} and retrying.")
                return "repatch"
            err = meta.get("error") or "unknown error"
            print(f"    [!] Cached {filename} marked patch_failed ({err}) — original.js preserved; waiting for engine_port.py update.")
            return "patch_failed"

        modded_name = meta.get("modded_file")
        modded_path = (out_dir / modded_name) if modded_name else None
        if not modded_path or not modded_path.exists() or modded_path.stat().st_size == 0:
            print(f"    [!] Previous run for {filename} did not complete patching — re-patching cached {orig_js.name}.")
            return "repatch"

        if current_ep_sha and current_ep_sha != cached_ep_sha:
            print(f"    [!] engine_port.py changed since last run — preserving {orig_js.name} and re-patching {filename}.")
            return "repatch"

        if not FULL_JS.exists():
            print(f"    [!] {FULL_JS.name} missing — restoring from cached {filename}.")
            publish_full(modded_path)
    except Exception as exc:
        print(f"    [!] Corrupt _meta.json for {filename} ({exc}) — preserving {orig_js.name} and re-patching.")
        return "repatch"

    return "up_to_date"

def fetch_page(url: str) -> str:
    resp = HTTP_SESSION.get(url, timeout=REQUEST_TIMEOUT)
    resp.raise_for_status()
    return resp.text

def fetch_page_conditional(url: str) -> tuple[str, bool]:

    cache = _load_json_safe(PAGE_CACHE_FILE) or {}
    req_headers: dict[str, str] = {}
    if cache.get("url") == url and cache.get("html"):
        if cache.get("etag"):
            req_headers["If-None-Match"] = cache["etag"]
        if cache.get("last_modified"):
            req_headers["If-Modified-Since"] = cache["last_modified"]

    resp = HTTP_SESSION.get(url, headers=req_headers or None, timeout=REQUEST_TIMEOUT)
    if resp.status_code == 304 and cache.get("html"):
        return str(cache["html"]), True
    resp.raise_for_status()

    html = resp.text
    _write_json_atomic(
        PAGE_CACHE_FILE,
        {
            "url": url,
            "etag": resp.headers.get("ETag") or "",
            "last_modified": resp.headers.get("Last-Modified") or "",
            "fetched_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "html": html,
        },
    )
    return html, False

MIN_BUNDLE_SIZE = 50_000

def _probe_js_size(url: str) -> int | None:

    try:
        r = HTTP_SESSION.get(
            url,
            headers={"Range": "bytes=0-1023"},
            timeout=REQUEST_TIMEOUT,
        )
        if r.status_code >= 400:
            return None
        cr = r.headers.get("Content-Range", "")
        if cr and "/" in cr:
            total_part = cr.split("/")[-1].strip()
            if total_part.isdigit():
                return int(total_part)
        return len(r.content)
    except Exception:
        pass

    return None

def extract_asset_graph(html: str, base_url: str) -> tuple[str | None, list[str]]:

    soup = BeautifulSoup(html, "html.parser")
    seen: set[str] = set()
    candidates: list[str] = []

    def add(url: str) -> None:
        url = url.split("?")[0]
        if url not in seen and url.endswith(".js") and "/packages/" not in url:
            seen.add(url)
            candidates.append(url)

    for tag in soup.find_all("script", src=True):
        if tag.get("type") == "module":
            add(urljoin(base_url, tag["src"]))

    for tag in soup.find_all("link", rel=True):
        if "modulepreload" in tag.get("rel", []):
            href = tag.get("href", "")
            if href.endswith(".js"):
                add(urljoin(base_url, href))

    if not candidates:
        return None, []

    best_url: str | None = None
    max_size: int = -1

    for url in candidates:
        name = url.split("/")[-1]
        size = _probe_js_size(url)
        if size is None:
            print(f"    Skipping {name} (size probe failed)")
            continue
        if size < MIN_BUNDLE_SIZE:
            print(f"    Skipping {name} ({size:,} bytes, too small)")
            continue
        print(f"    Candidate: {name} ({size:,} bytes)")
        if size > max_size:
            max_size = size
            best_url = url

    aux_chunks = [u for u in candidates if u != best_url]
    return best_url, aux_chunks

def extract_main_js_url(html: str, base_url: str) -> str | None:

    main_url, _ = extract_asset_graph(html, base_url)
    return main_url

_CHUNK_IMPORT_RE = re.compile(
    r'''(?:import\s*(?:[^;"'()]*?\bfrom\s*)?|export\s+[^;"']*?\bfrom\s*|import\s*\(\s*)(["'])([^"'\r\n]+\.js)\1'''
)
_VITE_MAPDEPS_RE = re.compile(r'__vite__mapDeps(?:\s*\(\s*|\s*=\s*[^;{}]*?)\[([^\]]*)\]')
_QUOTED_JS_RE = re.compile(r'''(["'])([^"'\r\n]+\.js)\1''')

def _discover_bundle_chunks(entry_text: str, entry_url: str) -> list[str]:

    parsed = urlparse(entry_url)
    origin = f"{parsed.scheme}://{parsed.netloc}/" if parsed.scheme and parsed.netloc else TARGET_URL
    urls: list[str] = []
    seen: set[str] = {entry_url.split("?")[0]}

    def _add_spec(spec: str) -> None:
        if "/packages/" in spec:
            return
        if spec.startswith("http://") or spec.startswith("https://"):
            sp = urlparse(spec)
            if parsed.netloc and sp.netloc != parsed.netloc:
                return
            u = spec.split("?")[0]
        elif spec.startswith("./c/") or spec.startswith("c/"):
            clean = spec[2:] if spec.startswith("./") else spec
            u = urljoin(origin, clean).split("?")[0]
        elif spec.startswith("./") or spec.startswith("../") or spec.startswith("/"):
            u = urljoin(entry_url, spec).split("?")[0]
        else:
            return
        if u.endswith(".js") and "/c/" in u and "/packages/" not in u and u not in seen:
            seen.add(u)
            urls.append(u)

    for m in _CHUNK_IMPORT_RE.finditer(entry_text):
        _add_spec(m.group(2))

    for md in _VITE_MAPDEPS_RE.finditer(entry_text):
        for q in _QUOTED_JS_RE.finditer(md.group(1)):
            _add_spec(q.group(2))

    return urls

def _download_chunks(chunk_urls: list[str], out_dir: Path, entry_url: str) -> list[str]:

    entry_clean = entry_url.split("?")[0]
    chunks_dir = out_dir / "chunks"
    saved: list[str] = []
    seen_urls: set[str] = {entry_clean}

    for raw_url in chunk_urls:
        url = raw_url.split("?")[0]
        if url in seen_urls or "/packages/" in url or not url.endswith(".js"):
            continue
        seen_urls.add(url)
        name = Path(urlparse(url).path).name
        if not name:
            continue
        chunks_dir.mkdir(parents=True, exist_ok=True)
        dest = chunks_dir / name
        if dest.exists() and dest.stat().st_size > 0:
            saved.append(name)
            continue
        try:
            r = HTTP_SESSION.get(url, timeout=REQUEST_TIMEOUT)
            if r.status_code < 400 and r.content:
                tmp = dest.with_suffix(".js.tmp")
                tmp.write_bytes(r.content)
                os.replace(tmp, dest)
                saved.append(name)
        except Exception as exc:
            print(f"    [!] Chunk download skipped ({name}: {exc})")

    return saved

def run_auto_port(
    out_dir: Path,
    bundle_url: str | None = None,
    chunks_dir: Path | None = None,
    version: str | None = None,
    skip_runtime: bool = False,
) -> Path | None:

    if not AUTO_PORT_SCRIPT.exists():
        print(f"    [!] engine_port.py missing ({AUTO_PORT_SCRIPT}) — skipping auto patcher")
        return None

    orig = out_dir / "original.js"
    if not orig.exists():
        print("    [!] original.js missing — cannot patch")
        return None

    tmp_out = out_dir / "_autoport_tmp.js"
    json_report_path = out_dir / "_autoport_report.json"
    cmd = [
        sys.executable,
        "-u",
        str(AUTO_PORT_SCRIPT),
        str(orig),
        "-o",
        str(tmp_out),
        "--quiet-report",
        "--json-report",
        str(json_report_path),
    ]
    if version:
        cmd.extend(["--version", version])
    if skip_runtime or os.environ.get("XENO_SKIP_RUNTIME", "").strip() in ("1", "true", "yes"):
        cmd.append("--skip-runtime")
    if bundle_url:
        cmd.extend(["--bundle-url", bundle_url])
    if chunks_dir and chunks_dir.is_dir() and any(chunks_dir.glob("*.js")):
        cmd.extend(["--chunks-dir", str(chunks_dir)])
    print(f"    Auto-patching mope.io: {orig.name}")

    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"

    started = time.monotonic()
    last_status = started
    timed_out = False
    captured_lines: list[str] = []

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
        cwd=str(out_dir),
        env=env,
    )

    line_queue: queue.Queue[str | None] = queue.Queue()

    def _reader() -> None:
        assert proc.stdout is not None
        try:
            for raw_line in proc.stdout:
                line_queue.put(raw_line)
        finally:
            line_queue.put(None)

    t = threading.Thread(target=_reader, daemon=True)
    t.start()

    eof = False
    while not eof:
        try:
            item = line_queue.get(timeout=0.25)
            if item is None:
                eof = True
            else:
                line = item.rstrip("\r\n")
                captured_lines.append(line)
                print(f"      {line}", flush=True)
        except queue.Empty:
            pass

        now = time.monotonic()
        if not eof and proc.poll() is None:
            if now - last_status >= AUTO_PORT_STATUS_SECONDS:
                print(f"      [auto-port still running: {now - started:.0f}s]", flush=True)
                last_status = now
            if now - started >= AUTO_PORT_TIMEOUT:
                proc.kill()
                proc.wait()
                timed_out = True
                break

    t.join(timeout=2.0)
    if proc.poll() is None:
        proc.wait()

    if timed_out:
        print(f"    [!] engine_port.py: Timeout after {AUTO_PORT_TIMEOUT}s")
        tmp_out.unlink(missing_ok=True)
        return None

    if proc.returncode != 0:
        print(f"    [!] engine_port.py failed with exit code {proc.returncode}")
        tmp_out.unlink(missing_ok=True)
        return None

    if not tmp_out.exists() or tmp_out.stat().st_size == 0:
        print("    [!] engine_port.py produced no output")
        tmp_out.unlink(missing_ok=True)
        return None

    patched = out_dir / "mope_full.js"
    os.replace(str(tmp_out), str(patched))
    publish_full(patched)
    print(f"    Ready (xeno mod applied): {patched} ({patched.stat().st_size:,} bytes)")
    return patched

def publish_full(client: Path) -> None:
    tmp = FULL_JS.with_suffix(".js.tmp")
    shutil.copyfile(client, tmp)
    os.replace(tmp, FULL_JS)
    print(f"    mope_full.js updated: {FULL_JS} ({FULL_JS.stat().st_size:,} bytes)")

_EXT_DIR_VERSION_RE = re.compile(r"^Xeno\s+Modpack\s+(\d+(?:\.\d+){1,3})$", re.IGNORECASE)

def _parse_version_tuple(raw: str | None) -> tuple[int, int, int] | None:
    if not raw or not isinstance(raw, str):
        return None
    s = raw.strip().lstrip("vV")
    m = re.match(r"^(\d+)(?:\.(\d+))?(?:\.(\d+))?", s)
    if not m:
        return None
    try:
        major = int(m.group(1))
        minor = int(m.group(2)) if m.group(2) is not None else 0
        patch = int(m.group(3)) if m.group(3) is not None else 0
        return (major, minor, patch)
    except ValueError:
        return None

def _bump_version(ver: tuple[int, int, int], raw: str | None = None) -> str:
    parts = [p for p in (raw or "").strip().lstrip("vV").split(".") if p]
    if len(parts) >= 3 and ver[2] > 0:
        return f"{ver[0]}.{ver[1]}.{ver[2] + 1}"
    return f"{ver[0]}.{ver[1] + 1}"

def _discover_latest_extension() -> tuple[tuple[int, int, int] | None, str | None, Path | None]:
    best_ver: tuple[int, int, int] | None = None
    best_raw: str | None = None
    best_dir: Path | None = None

    def _consider(raw_ver: str | None, d: Path | None) -> None:
        nonlocal best_ver, best_raw, best_dir
        ver = _parse_version_tuple(raw_ver)
        if ver is not None and (best_ver is None or ver > best_ver):
            best_ver = ver
            best_raw = (raw_ver or "").strip().lstrip("vV")
            best_dir = d

    ver_json = _load_json_safe(VERSION_FILE)
    if ver_json and ver_json.get("version"):
        _consider(str(ver_json["version"]), EXTENSION_DIR if EXTENSION_DIR.is_dir() else None)

    if (EXTENSION_DIR / "manifest.json").is_file():
        m_data = _load_json_safe(EXTENSION_DIR / "manifest.json")
        if m_data and m_data.get("version"):
            _consider(str(m_data["version"]), EXTENSION_DIR)

    ext_state = _load_json_safe(EXTENSION_STATE_FILE) or {}
    if ext_state.get("last_version"):
        _consider(str(ext_state["last_version"]), EXTENSION_DIR if EXTENSION_DIR.is_dir() else None)

    if BASE_DIR.is_dir():
        for entry in BASE_DIR.iterdir():
            if not entry.is_dir():
                continue
            m = _EXT_DIR_VERSION_RE.match(entry.name.strip())
            if not m:
                continue
            raw_v = m.group(1)
            manifest_path = entry / "manifest.json"
            manifest_data = _load_json_safe(manifest_path) if manifest_path.is_file() else None
            if manifest_data and manifest_data.get("version"):
                mv = _parse_version_tuple(str(manifest_data["version"]))
                dv = _parse_version_tuple(raw_v)
                if mv is not None and (dv is None or mv > dv):
                    raw_v = str(manifest_data["version"])
            _consider(raw_v, entry)

    return best_ver, best_raw, best_dir

def _compute_next_version() -> tuple[str | None, str]:
    best_ver, best_raw, _ = _discover_latest_extension()
    default_ver = _parse_version_tuple(DEFAULT_BASE_VERSION) or (8, 2, 0)
    if best_ver is None or best_ver < default_ver:
        return best_raw, DEFAULT_BASE_VERSION
    return best_raw, _bump_version(best_ver, best_raw)

_DEFAULT_ICON_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAO90lEQVR42u2deVBT1xrAk0AgCZsBBFGgCigk"
    "IqJ99qFUZCibC+q4AkLr1LaC1imif8hMVVye4Aw4AtWxoogL2oW2aEfrgqJQBFEE1BZFQHEBakW2ABpuMu/L"
    "vcklJCG5gYAs5zdMSEhyl++c823nfAcaDYFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBQCAQCASCElZW"
    "VuPGjevTIQwMDOhIkNpja2u7du1aPp/f1wOZc7mrVq3i8XlIphRxc3NLPZy6bes2lqGhbo7IZDIPHTqUnp7u"
    "7OyM5NsTdDpt0qRJJ06cfPTo0cyZs3R8dAaDHrMlRiBoO3369LRp0+h0pJa64erqeuzYsY6Ot1lZZy0tLfvr"
    "NP7+/vX19UKh8Lfffps1a5YeAzUDDeRw/vx5obATemdUVBSDwejf8zk5OpaVlolwcnPzgoKC9PT06CNR4dBn"
    "z5598eJFrBMDnjx54unpOUDn5nJHXfzjD2gADKesrCw0NBTsxAhpBujjixYtyv8zH+6d6Ig//5zJ5XIH9CLA"
    "Nz1x4oQIE4nFYklLdGLl5eWRkZE8Hg8MtYsL/MCDM/4gfSRwcXGRvnSRPpfh7ODgMJCWhc1mw9W6KCK9MGfn"
    "SfAwevTobr2eRpszZ05hQSEpevgdFxfX72pHJfr6+nBuEL2kGUTSZhBhInJkaEtnZ+fmzZsH5uJNTEyyr2T3"
    "dKlwJWDqtmzZMmqUGfmVGTNmnD17Ft4SyWhra1+zZs171YM0GoQIHe0d0ABikRyYSFvIJty2bVt/D4PRlpY3"
    "b96UnBMTiZWupKWlZefOnRbmXFLXg1//+++/y4sevltTU+Ph4TEodGJAQEBTU5Oo78jEER8f339uro2NTcnd"
    "ErFYrNgBRKK3b9+mpqba2dmS3QuiWfjLu3fvFK4UbK+CdnrPwPCEMSvSETAO0tLSwMzo/DodHR0fPnykfEbo"
    "3RmnMiCM6or/zc1BwTY3NysP0/37k0D9DjrfYOrUqbW1tRr7OMWhAD8Q8YGDq8Mr5PP5L56/UL6M0tJScCjJ"
    "MQe/Q0JCXrx4oagkxeLOTiw6Onrw+mdOTk4QhfdRC3U9xTCILcG71U1+Zoqbskxh1H799deGchkbaKQLFy5g"
    "qjpKS3NLcHDwYPeRQcMWFxeLdMePP/zQ9zbw+K/Hq1evSB0CtLa2bt++HXwh0tRYWVmlpKR0dHSocBDE4seP"
    "H4MpHhpxioWFRV5uno6sgWQc/Prrrxw2u9fX4+3t3djYKJU+fsCMjAx7e3vSzDP19b/66qt///1XWUNKbDUm"
    "up5zHZpnKMWKxsbG2dnZivcje5mQkCC5W22Ao40aNaoXV7J48WKBQECIHigsLPTyms2QyR6efPjhhwUFBWrs"
    "E8SbhrrKKg8kHA7n/PnzXaMe69LsXl5ek/n8yspKrQxDfn4+tKtW17AqNFTiQeJfb2ho+Pzzz0mrDi1gZGS0"
    "N34v+QGVJnfv3r3vJ8rVCSwWC7SHJGqXM2rwctOmaDquc69fv67ZL8Kk/h8cA8aBmZkpxbOHhoSCXy+Ro7AT"
    "nNpxY8cq6KXy8odqTtvW1vbll18O+bwV2M+TJ0/KWz/g2rVrRB9ks1m/ZP6iVeScl5dHJe0FshO+E0JjFxUV"
    "gYvZzUSZm0NsJQlrezypuK6uztPz42GSOwQTl56ejmFdUoaOaSubpzZgMg9/f1grs3zr1i0bmzFqzrgxaiOI"
    "HpzO8PBweQUCnv7KFStqamrUxyVlpWUODg7DKn8LmvfIkSNdfoVI9M0338hndxMTEjCMev5IXFFRATGHikQx"
    "nR4XFw9qHRxKCGXl3xprMzYrK0vjoc+dO2dmZjYMc+jQBsfSjpFSBseD0X027X+7d2uVtquuqp4wYYLCDElS"
    "UhKEtbNmKc7Hzps7D7SKRl23f//+wZhj0GEbHD16FNoABoFQKOTxFJdZxMTEaDMORBB1f/DBB7KDM2JjYzdu"
    "3KiQQWKz2YmJid0TmSoArRgZuW74zyVBG4BDQtxzcnKy8geioqLA+aNuD6qrqydOnAjddsGCBcrrn2Ao/P13"
    "uUYL39Dwxt/fnzZC0MdtMgjlzZs3pqamyhMMERERGjusPE+fPMVXaSie5dtvv4V+3ZVr7oGqqqrJkyfTRhQg"
    "nYyMDJDyF198ofIDEDEpp+DVAG3p6upKft3W1vbq1auqjIciOdev24yxoY1ADA0MMjMzwanvadolODiY7L8a"
    "DXJ8fDxTXxri+vn6vXz5UvP38BxDf0w5DJ042dAQ2oDHc+npAytXrlTfBiD99vZ2Ml6FkGLXrl0Qf6nJcpMT"
    "n7t37dbtZMPQHAeGhp/4ftLTuzA4li5d2tbW1lMD1NfXe3t702VzhznXcqjoq8bGRjgsDUGRhQsXQjdXyAsB"
    "JSUlEAeA7QX3f/78+bUva6lI/+bNm2h5q9YsXboM657OSz+WborPpTCZzH379mn0mqDNwKqDX8QcxnFWP2Fs"
    "bJyTk0OmMSCCW7duPZHQt7SwuHL5iiSyU+dn4sqqrt7P15d0VcH8mJiYINlqxsLC4saNXDEO9Py6urqAgABC"
    "+tPc3cvLy6monYKCAgeHCbJ0Bc3Hx+f+/fuFhYXW1tZIwuqws7W7d+8+2fdBZETiAZR+ZGRkS0tLt46PqVA7"
    "MFzi4uJIXxNGDMSApL56WF7u5OiI5KwaNze36upqQsTgWYKnz2axoP+ampieOXMGk61JVcOrV68CAwNJtRPg"
    "7//s2TOFOa+XL15Onz4dSVsR0DONjdKldoTaIf7O5/EePHhARe0U3ykmc/qg8RMSElQYatlUpXL2dGT7nUFB"
    "7e3StSHga9rb29PwRP+8efOIxQ0aM3Tnzp0zMuJI9Zid3Z95f6pfFtb4phG1gSzyWrIUvH5CvYC+JnwVUOI7"
    "d+4Eha4xwQC+5o4dO0hfc8mSJV3LL7AerAX+Ej7m4fHfkd4AERERhJRBfYeFhRHejr2dXV4epVVGr1+/DgwI"
    "JHQ+GIzkpGSMzGxjPS6AJJ/DOPD19R2hotfT09uzZw+hpm/duuWIq2/wdvz8/MBOak7JicWlpaUTnZwkgTG0"
    "mb19fn4+uRKL+ox/R0fH8uXLR1y5FYPBSD2cSixRPpJ6hMNm0XGlv2HDBqnawdRmQzFRVlYWV7Zsa46Xl2SN"
    "sFYFCli3qbEFCxaMIOkzmczjx4+DrhAIBKCC6LL466cff6KwsloMbbZ7tzSvqa/HiI6OllSLEIFbr+pEAEGr"
    "YO7cwBEhfTabDZ0XwzBQO87OznhmTVJqUPm4UqPsQMTNzS0rV64krLeZqenpjNOq9bv2tTrQBuB0DXPpm3PN"
    "s7OvCoWdiYmJhoaGdFzpr1u3TkX+WdWaWQjTZsz4DyF9Ho9XilfO1tfXp6WlQatMdXMrLi7WGKypawOBYPHi"
    "xcPWHoCZvVd2D4Ks+fPnE8GqqalpxqlTFAV05coVYm2WHoMeHh7e1Nh06dLlZcuWsVgsusyjNedys7OzMeUq"
    "MMoLL8ACgTM2DKU/fvz4qqrqGzdyIUoi5OU+deojhcoh1SurJcI8cOCAAV6TDNY7NnYHmJDJkyerrCkz4nAu"
    "XLigrR1W8IsWLVo4rMbBpEnODx8+3Lp1KxkuQS9TKMXqaT4d4qzNmzcRsjYwYAYGznUC11Pt6ST1zMdP9KFC"
    "QaKLfD7xGSbSnz59OkRV5GpZDpt98OBBatZS3NDQAPqqd25u0v6kXttkAFSct/ecIS99iDNTUlLIOgs+n198"
    "h2ox04MHD5RX0mmR5KDTY2NjtVp2pzyT7OXlNbSlH7QgiMgugDgi1ka0trZSchkxUUZGhralGSrZtGmTVku+"
    "FPyilpYWiMyHqNWdQE4/gVL+/tD33Tqj2n4ZHxevwxoVbZd8Kesid3f3ITwObG1tc3NzMYySB4IvmI3U+TVA"
    "lKCyFJKij/T8+XP5eu6hlGqG2FK5Uren+iwIqfx8VYx3DofT9z0CwJiDb9PrcVBVVUWuyh4yCZ+4PXEQ14g1"
    "9XoQPYyPoqLb47vfIZgNJ0fH+Pj4DRs26OnpQCP5+Pg0NTURVai9ADzpvm5GOWCMthx9+fJl6lsVZGZmGhkZ"
    "yXV5duiq0JycnMbGpuXLV+hwD4+ZM2fW19VTjc6U1GZFRQUxWzeo4fN5FY8qRBTm0EV4HeR33x1gMvVlLWe5"
    "JSamtrYW/l5bW+fpOasfLg/fPaJXgwDu6G7x3UFdzxQSHPKm4Y0KR1PVDXcKO3fsiKXjzP7446NHj4LbR2Ru"
    "ioqK+k/ngkV9+vSpmqXX6rl06RKLxRp0oudwjOQrwjT6GM3NzUuWLDHicNasWUNsCEZq5zNnzpAz7P2Eg4ND"
    "hWSPkV6lTvHpIF3tKKIbXFxcSktLqd8CKJlPwz/dt2/fP/X/SEUv28Nn+/btjAHZRs7Ozo5Y8KJFBltuPvlY"
    "WppOXAPdeNnkkh5KOwVhopqnNfhGbV2jngg7V6xYMZBXPsbaWrpphDZmgMxwp6amvueCA1CFKSkppPYQUxvR"
    "5D3IP3n27Nm0adMG/hZMjI3BB7t9+/adO/AjT3HxnWLiGf4uvC4m9r+Rv9PExMT3Jn0HB8eCgkLZNnhdOkQo"
    "hIdOjHyQ/MLI5yq5e/euQgHwgAaMlOFyudDhiIIcYhYa7grClPdw0cuWLXv9+jVRN4Hh5Y8HDx708/ODUMXa"
    "2mq0DCsrK2s5rKwlr+X/NGaM5MeQNZT2hvH09MSNh9RlgA60evVnA6p2kpKSoEcTov/rr7/Xr18/PEv91bh8"
    "bPauXbva29qJcdDR0TFAC1vc3d1xbwdEj+Xn5wcFBQ3hrXX6jKur67Vr14i1eAKBwN/Pr3+9t+DgECKhX1JS"
    "Cg2OdrOn4VNv0Rs3trW1wTgA4Xz00Uf9cho2i52cnPz2rRCcgZCQkMEVgwwCpri63rhxA7TC82f9kLiGgQY+"
    "GJgd8PcHS+gx+ICAYPXq1RBgVlZW6ixpCuMrKiqqrKzss08/00e1hhSwtLSE6Ky0pMSq75scg4sIaicsLAyJ"
    "XruoQvI/R/xOnjzVp6LMKVPcwsLCB2POb4gAfnl4eDi7dwLkckcp7P2F6F2APaI3BkEgEAgEAoFAIBAIBAKB"
    "QCAQCAQCgUAgEAgEAoFAIBAIBAKBGDn8H6ECZdx+FlSuAAAAAElFTkSuQmCC"
)

def _build_fallback_icon_png(size: int = 128) -> bytes:

    if size == 128:
        try:
            data = base64.b64decode(_DEFAULT_ICON_PNG_B64)
            if data.startswith(b"\x89PNG\r\n\x1a\n"):
                return data
        except Exception:
            pass
    raw = bytearray()
    center = (size - 1) / 2.0
    arm_half = size * 0.34
    thick = max(4.0, size * 0.085)
    for y in range(size):
        raw.append(0)
        dy = y - center
        for x in range(size):
            dx = x - center
            in_box = abs(dx) <= arm_half and abs(dy) <= arm_half
            on_x = in_box and (abs(dx - dy) <= thick or abs(dx + dy) <= thick)
            if on_x:
                raw.extend((229, 229, 229, 255))
            else:
                raw.extend((0, 0, 0, 255))

    def _chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")

def _find_extension_icon_bytes(template_dir: Path | None) -> bytes:
    candidates: list[Path] = [BASE_DIR / "icon.png"]
    for p in sorted(BASE_DIR.glob("icon*.png")):
        if p not in candidates:
            candidates.append(p)
    if template_dir and template_dir.is_dir():
        candidates.append(template_dir / "icon.png")
    for cand in candidates:
        try:
            if cand.is_file() and cand.stat().st_size > 0:
                data = cand.read_bytes()
                if data.startswith(b"\x89PNG\r\n\x1a\n"):
                    return data
        except Exception:
            pass
    return _build_fallback_icon_png(128)

def _resolve_bundle_url_filter(bundle_url: str | None, filename: str | None) -> str:
    if bundle_url:
        path = urlparse(bundle_url).path.lstrip("/")
        if path:
            return f"||mope.io/{path}"
    if filename:
        clean_name = Path(filename).name
        if clean_name.startswith("index-"):
            return f"||mope.io/{clean_name}"
        return f"||mope.io/c/{clean_name}"
    return "||mope.io/c/*.js"

def generate_extension_folder(
    patched_js: Path,
    bundle_url: str | None = None,
    filename: str | None = None,
    version: str | None = None,
    previous_version: str | None = None,
    orig_sha256: str | None = None,
) -> Path:

    if not patched_js.is_file() or patched_js.stat().st_size == 0:
        raise FileNotFoundError(f"Patched bundle missing or empty: {patched_js}")

    _, prev_raw, template_dir = _discover_latest_extension()
    if version:
        next_ver = version.strip().lstrip("vV")
    else:
        _, next_ver = _compute_next_version()

    ext_dir = EXTENSION_DIR
    ext_dir.mkdir(parents=True, exist_ok=True)

    matches = list(DEFAULT_MOPE_MATCHES)
    if template_dir and (template_dir / "manifest.json").is_file():
        tpl_manifest = _load_json_safe(template_dir / "manifest.json")
        if tpl_manifest and isinstance(tpl_manifest.get("host_permissions"), list):
            extra = [
                h for h in tpl_manifest["host_permissions"]
                if isinstance(h, str)
                and h.startswith("https://")
                and "mope.io" in h
                and "s3.mope.io" not in h
                and "api.mope.io" not in h
            ]
            if extra:
                seen_m = set(matches)
                for h in extra:
                    if h not in seen_m:
                        seen_m.add(h)
                        matches.append(h)

    host_perms = list(matches)
    for extra_host in (
        "https://s3.mope.io/*",
        "https://api.mope.io/*",
        "https://raw.githubusercontent.com/*",
        "https://cdn.jsdelivr.net/*",
    ):
        if extra_host not in host_perms:
            host_perms.append(extra_host)

    manifest = {
        "manifest_version": 3,
        "name": EXTENSION_PREFIX,
        "version": next_ver,
        "description": f"{EXTENSION_PREFIX} — Auto-updating Mope.io client fetched from GitHub",
        "icons": {
            "16": "icon.png",
            "32": "icon.png",
            "48": "icon.png",
            "128": "icon.png",
        },
        "action": {
            "default_title": f"{EXTENSION_PREFIX} {next_ver}",
            "default_icon": "icon.png",
        },
        "permissions": [
            "declarativeNetRequest",
            "storage",
            "unlimitedStorage",
            "alarms",
        ],
        "host_permissions": host_perms,
        "background": {
            "service_worker": "background.js",
        },
        "web_accessible_resources": [
            {
                "resources": ["loader.js"],
                "matches": matches,
            }
        ],
        "declarative_net_request": {
            "rule_resources": [
                {
                    "id": "ruleset_1",
                    "enabled": True,
                    "path": "rules.json",
                }
            ]
        },
        "content_scripts": [
            {
                "matches": matches,
                "js": ["inject.js"],
                "run_at": "document_start",
            }
        ],
    }

    url_filter = _resolve_bundle_url_filter(bundle_url, filename)
    rules: list[dict] = [
        {
            "id": 1,
            "priority": 1,
            "action": {
                "type": "redirect",
                "redirect": {
                    "extensionPath": "/loader.js",
                },
            },
            "condition": {
                "regexFilter": r"^https://(?:www\.|v2\.|beta-us\.)?mope\.io/(?:c/)?index-[^/?#]+\.js(?:\?.*)?$",
                "resourceTypes": [
                    "script",
                ],
            },
        }
    ]
    if url_filter and url_filter != "||mope.io/c/*.js":
        rules.append(
            {
                "id": 2,
                "priority": 2,
                "action": {
                    "type": "redirect",
                    "redirect": {
                        "extensionPath": "/loader.js",
                    },
                },
                "condition": {
                    "urlFilter": url_filter,
                    "resourceTypes": [
                        "script",
                    ],
                },
            }
        )

    background_js = (
        f"const GITHUB_OWNER = '{GITHUB_OWNER}';\n"
        f"const GITHUB_REPO = '{GITHUB_REPO}';\n"
        f"const GITHUB_BRANCH = '{GITHUB_BRANCH}';\n"
        "const RAW_BASE = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}`;\n"
        "const CDN_BASE = `https://cdn.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@${GITHUB_BRANCH}`;\n"
        "const STORAGE_KEY = 'xeno_github_client_cache_v1';\n"
        "const DYNAMIC_RULE_ID = 100;\n"
        "const VERSION_CHECK_TTL_MS = 15000;\n\n"
        "const _probeCache = new Map();\n"
        "let _inflightClientPromise = null;\n\n"
        "async function _fetchTextWithFallback(relPath) {\n"
        "  const bust = `t=${Date.now()}`;\n"
        "  const urls = [\n"
        "    `${RAW_BASE}/${relPath}?${bust}`,\n"
        "    `${CDN_BASE}/${relPath}?${bust}`,\n"
        "  ];\n"
        "  let lastErr = null;\n"
        "  for (const url of urls) {\n"
        "    try {\n"
        "      const res = await fetch(url, { cache: 'no-store' });\n"
        "      if (res && res.ok) return await res.text();\n"
        "      lastErr = new Error(`HTTP ${res ? res.status : 0} from ${url}`);\n"
        "    } catch (err) {\n"
        "      lastErr = err;\n"
        "    }\n"
        "  }\n"
        "  throw lastErr || new Error(`Failed to fetch ${relPath}`);\n"
        "}\n\n"
        "async function _syncDynamicBundleRule(urlFilter) {\n"
        "  if (!urlFilter || typeof urlFilter !== 'string') return;\n"
        "  const trimmed = urlFilter.trim();\n"
        "  if (!trimmed || trimmed === '||mope.io/c/*.js') return;\n"
        "  try {\n"
        "    await chrome.declarativeNetRequest.updateDynamicRules({\n"
        "      removeRuleIds: [DYNAMIC_RULE_ID],\n"
        "      addRules: [{\n"
        "        id: DYNAMIC_RULE_ID,\n"
        "        priority: 2,\n"
        "        action: { type: 'redirect', redirect: { extensionPath: '/loader.js' } },\n"
        "        condition: { urlFilter: trimmed, resourceTypes: ['script'] },\n"
        "      }],\n"
        "    });\n"
        "  } catch (e) {}\n"
        "}\n\n"
        "async function _loadCachedClient() {\n"
        "  try {\n"
        "    const data = await chrome.storage.local.get(STORAGE_KEY);\n"
        "    const entry = data && data[STORAGE_KEY];\n"
        "    return entry && typeof entry === 'object' ? entry : null;\n"
        "  } catch (e) { return null; }\n"
        "}\n\n"
        "async function _saveCachedClient(entry) {\n"
        "  try { await chrome.storage.local.set({ [STORAGE_KEY]: entry }); } catch (e) {}\n"
        "}\n\n"
        "async function _ensureLatestClient(forceCheck = false) {\n"
        "  if (_inflightClientPromise) return _inflightClientPromise;\n"
        "  _inflightClientPromise = (async () => {\n"
        "    const cached = await _loadCachedClient();\n"
        "    const now = Date.now();\n"
        "    if (!forceCheck && cached && typeof cached.code === 'string' && cached.code.length > 0 && cached.checkedAt && now - cached.checkedAt < VERSION_CHECK_TTL_MS) {\n"
        "      return { ok: true, code: cached.code, version: cached.version || 'latest', source: 'cache' };\n"
        "    }\n"
        "    try {\n"
        "      const metaRaw = await _fetchTextWithFallback('version.json');\n"
        "      const meta = JSON.parse(metaRaw);\n"
        "      const remoteVer = typeof meta.version === 'string' ? meta.version : '';\n"
        "      const remoteSha = typeof meta.sha256_client === 'string' ? meta.sha256_client : '';\n"
        "      const remoteFilter = typeof meta.url_filter === 'string' ? meta.url_filter : '';\n"
        "      if (remoteFilter) await _syncDynamicBundleRule(remoteFilter);\n"
        "      const cacheMatches = cached && typeof cached.code === 'string' && cached.code.length > 0 && ((remoteSha && cached.sha256_client === remoteSha) || (!remoteSha && remoteVer && cached.version === remoteVer));\n"
        "      if (cacheMatches) {\n"
        "        await _saveCachedClient(Object.assign({}, cached, { checkedAt: now, url_filter: remoteFilter || cached.url_filter || '' }));\n"
        "        return { ok: true, code: cached.code, version: remoteVer || cached.version || 'latest', source: 'cache-verified' };\n"
        "      }\n"
        "      const code = await _fetchTextWithFallback('mope_full.js');\n"
        "      if (!code || code.length < 1000) throw new Error('Fetched mope_full.js was empty or invalid');\n"
        "      const nextEntry = { version: remoteVer || 'latest', sha256_client: remoteSha, url_filter: remoteFilter, bundle_url: meta.bundle_url || '', code, checkedAt: now, updatedAt: now };\n"
        "      await _saveCachedClient(nextEntry);\n"
        "      try { chrome.action.setTitle({ title: remoteVer ? `Xeno Modpack ${remoteVer}` : 'Xeno Modpack' }); } catch (e) {}\n"
        "      return { ok: true, code, version: nextEntry.version, source: 'github' };\n"
        "    } catch (err) {\n"
        "      if (cached && typeof cached.code === 'string' && cached.code.length > 0) {\n"
        "        return { ok: true, code: cached.code, version: cached.version || 'cached', source: 'offline-cache' };\n"
        "      }\n"
        "      return { ok: false, error: err && err.message ? err.message : String(err) };\n"
        "    }\n"
        "  })().finally(() => { _inflightClientPromise = null; });\n"
        "  return _inflightClientPromise;\n"
        "}\n\n"
        "try {\n"
        "  chrome.alarms.create('xeno_github_sync', { periodInMinutes: 5 });\n"
        "  chrome.alarms.onAlarm.addListener((alarm) => { if (alarm && alarm.name === 'xeno_github_sync') _ensureLatestClient(true); });\n"
        "} catch (e) {}\n"
        "chrome.runtime.onInstalled.addListener(() => { _ensureLatestClient(true); });\n"
        "chrome.runtime.onStartup.addListener(() => { _ensureLatestClient(true); });\n\n"
        "chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {\n"
        "  if (!msg || typeof msg !== 'object') return false;\n"
        "  if (msg.type === 'xeno_warmup') {\n"
        "    _ensureLatestClient(false).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));\n"
        "    return true;\n"
        "  }\n"
        "  if (msg.type === 'xeno_get_client') {\n"
        "    _ensureLatestClient(!!msg.force).then((res) => sendResponse(res)).catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));\n"
        "    return true;\n"
        "  }\n"
        "  if (msg.type === 'xeno_probe' && typeof msg.url === 'string') {\n"
        "    const u = msg.url;\n"
        "    if (!u.startsWith('https://s3.mope.io/') && !/^https:\\/\\/api\\.mope\\.io\\/inventory\\/skins\\/[^/]+\\/animation/i.test(u)) {\n"
        "      sendResponse({ ok: true, status: 200 });\n"
        "      return false;\n"
        "    }\n"
        "    const hit = _probeCache.get(u);\n"
        "    if (hit && hit.exp > Date.now()) { sendResponse({ ok: hit.ok, status: hit.status }); return false; }\n"
        "    (async () => {\n"
        "      let res = null;\n"
        "      try {\n"
        "        res = await fetch(u, { method: 'HEAD', cache: 'no-store' });\n"
        "        if (res && (res.status === 403 || res.status === 405)) res = await fetch(u, { method: 'GET' });\n"
        "      } catch (e) {}\n"
        "      const status = res ? res.status : 0;\n"
        "      const ok = !!(res && res.ok);\n"
        "      _probeCache.set(u, { ok, status, exp: Date.now() + (ok ? 86400000 : 604800000) });\n"
        "      if (_probeCache.size > 1000) _probeCache.delete(_probeCache.keys().next().value);\n"
        "      sendResponse({ ok, status });\n"
        "    })();\n"
        "    return true;\n"
        "  }\n"
        "  return false;\n"
        "});\n"
    )

    inject_js = (
        "try{if(document.documentElement)document.documentElement.dataset.xenoExtBridge='1';}catch(e){}\n"
        "try{chrome.runtime.sendMessage({type:'xeno_warmup'},()=>{void chrome.runtime.lastError;});}catch(e){}\n"
        "const _handledClientReqs=new Set();\n"
        "window.addEventListener('message',(ev)=>{\n"
        "if(ev.source!==window)return;\n"
        "const d=ev.data;\n"
        "if(!d||typeof d!=='object')return;\n"
        "if(d.__xenoProbe==='req'&&d.id&&typeof d.url==='string'){\n"
        "try{\n"
        "chrome.runtime.sendMessage({type:'xeno_probe',url:d.url},(res)=>{\n"
        "const err=chrome.runtime.lastError;\n"
        "window.postMessage({__xenoProbe:'res',id:d.id,ok:err?true:!!(res&&res.ok),status:res?res.status:0},'*');\n"
        "});\n"
        "}catch(e){window.postMessage({__xenoProbe:'res',id:d.id,ok:true,status:0},'*');}\n"
        "return;\n"
        "}\n"
        "if(d.__xenoClient==='req'&&d.id){\n"
        "if(_handledClientReqs.has(d.id))return;\n"
        "_handledClientReqs.add(d.id);\n"
        "window.postMessage({__xenoClient:'ack',id:d.id},'*');\n"
        "try{\n"
        "chrome.runtime.sendMessage({type:'xeno_get_client'},(res)=>{\n"
        "const err=chrome.runtime.lastError;\n"
        "_handledClientReqs.delete(d.id);\n"
        "if(err||!res){\n"
        "window.postMessage({__xenoClient:'res',id:d.id,ok:false,error:(err&&err.message)||'Extension background unavailable'},'*');\n"
        "return;\n"
        "}\n"
        "window.postMessage({__xenoClient:'res',id:d.id,ok:!!res.ok,code:res.code||'',version:res.version||'latest',source:res.source||'github',error:res.error||''},'*');\n"
        "});\n"
        "}catch(e){_handledClientReqs.delete(d.id);window.postMessage({__xenoClient:'res',id:d.id,ok:false,error:e&&e.message?e.message:String(e)},'*');}\n"
        "}\n"
        "});\n"
    )

    loader_js = (
        "const requestClient=()=>new Promise((resolve,reject)=>{\n"
        "const id='xc_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);\n"
        "let settled=false,acked=false,retryTimer=null;\n"
        "const cleanup=()=>{clearTimeout(timeout);if(retryTimer){clearInterval(retryTimer);retryTimer=null;}window.removeEventListener('message',onMsg);};\n"
        "const timeout=setTimeout(()=>{if(settled)return;settled=true;cleanup();reject(new Error('Timed out waiting for Xeno GitHub client'));},25000);\n"
        "const onMsg=(ev)=>{\n"
        "if(ev.source!==window)return;\n"
        "const d=ev.data;if(!d||d.id!==id)return;\n"
        "if(d.__xenoClient==='ack'){acked=true;if(retryTimer){clearInterval(retryTimer);retryTimer=null;}return;}\n"
        "if(d.__xenoClient!=='res'||settled)return;\n"
        "settled=true;cleanup();\n"
        "if(d.ok&&typeof d.code==='string'&&d.code.length>0)resolve({code:d.code,version:d.version||'latest',source:d.source||'github'});\n"
        "else reject(new Error(d.error||'Failed to fetch Xeno client from GitHub'));\n"
        "};\n"
        "window.addEventListener('message',onMsg);\n"
        "const sendReq=()=>{if(!settled&&!acked)window.postMessage({__xenoClient:'req',id},'*');};\n"
        "sendReq();retryTimer=setInterval(sendReq,60);\n"
        "});\n"
        "(async()=>{\n"
        "try{\n"
        "const{code,version,source}=await requestClient();\n"
        "console.log(`Xeno Modpack ${version} loaded from GitHub (${source})!`);\n"
        "const blob=new Blob([code],{type:'application/javascript'});\n"
        "const blobUrl=URL.createObjectURL(blob);\n"
        "try{await import(/* @vite-ignore */ blobUrl);}\n"
        "catch(e){const s=document.createElement('script');s.type='module';s.textContent=code;(document.head||document.documentElement||document.body).appendChild(s);}\n"
        "finally{setTimeout(()=>URL.revokeObjectURL(blobUrl),10000);}\n"
        "}catch(err){console.error('[Xeno Modpack] Failed to load client from GitHub:',err);}\n"
        "})();\n"
    )

    icon_bytes = _find_extension_icon_bytes(template_dir)

    _write_json_atomic(ext_dir / "manifest.json", manifest)
    _write_json_atomic(ext_dir / "rules.json", rules)
    _write_text_atomic(ext_dir / "background.js", background_js)
    _write_text_atomic(ext_dir / "inject.js", inject_js)
    _write_text_atomic(ext_dir / "loader.js", loader_js)
    _write_bytes_atomic(ext_dir / "icon.png", icon_bytes)

    index_sha = sha256_file(patched_js)
    resolved_fn = filename or (Path(urlparse(bundle_url).path).name if bundle_url else None)
    _write_json_atomic(
        VERSION_FILE,
        {
            "version": next_ver,
            "previous_version": previous_version or prev_raw,
            "bundle_filename": resolved_fn,
            "bundle_url": bundle_url,
            "url_filter": url_filter,
            "sha256_original": orig_sha256,
            "sha256_client": index_sha,
            "engine_port_sha256": _engine_port_sha256(),
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        },
    )
    _write_json_atomic(
        EXTENSION_STATE_FILE,
        {
            "last_version": next_ver,
            "last_extension_dir": ext_dir.name,
            "last_bundle_filename": resolved_fn,
            "last_bundle_url": bundle_url,
            "last_url_filter": url_filter,
            "last_index_sha256": index_sha,
            "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        },
    )
    print(f"    Extension updated: {ext_dir} (version {next_ver}, filter {url_filter})")
    return ext_dir

def _ensure_extension_for_current(bundle_url: str | None, filename: str) -> Path | None:

    if not FULL_JS.is_file() or FULL_JS.stat().st_size == 0:
        return None
    required_files = ("manifest.json", "rules.json", "background.js", "inject.js", "loader.js", "icon.png")
    if EXTENSION_DIR.is_dir() and all((EXTENSION_DIR / f).is_file() for f in required_files) and VERSION_FILE.is_file():
        ver_data = _load_json_safe(VERSION_FILE) or {}
        if ver_data.get("sha256_client") == sha256_file(FULL_JS):
            return None
    ver_data = _load_json_safe(VERSION_FILE) or {}
    return generate_extension_folder(
        FULL_JS,
        bundle_url=bundle_url,
        filename=filename,
        version=ver_data.get("version"),
        orig_sha256=ver_data.get("sha256_original"),
    )

def _mark_patch_failed(
    out_dir: Path,
    filename: str,
    bundle_url: str | None,
    orig_bytes: bytes,
    existing_meta: dict | None,
    err: Exception,
) -> None:

    meta = dict(existing_meta or {})
    meta.update({
        "filename": filename,
        "url": bundle_url or meta.get("url"),
        "sha256_original": meta.get("sha256_original") or sha256_bytes(orig_bytes),
        "size_original": meta.get("size_original") or len(orig_bytes),
        "downloaded_at": meta.get("downloaded_at") or time.strftime("%Y-%m-%d %H:%M:%S"),
        "failed_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "status": "patch_failed",
        "error": str(err),
        "engine_port_sha256": _engine_port_sha256(),
    })
    _write_json_atomic(out_dir / "_meta.json", meta)

def process_script(
    url: str,
    html_chunks: list[str] | None = None,
    target_version: str | None = None,
    skip_runtime: bool = False,
) -> str | None:
    filename = Path(urlparse(url).path).name
    if not filename.endswith(".js"):
        return None

    out_dir = script_out_dir(filename)

    print(f"[+] Found updated script: {filename}")
    print(f"    Downloading {url} ...")
    resp = HTTP_SESSION.get(url, timeout=REQUEST_TIMEOUT)
    resp.raise_for_status()
    data = resp.content
    digest = sha256_bytes(data)
    print(f"    Received {len(data):,} bytes, sha256 {digest[:16]}...")

    tmp_dir = Path(tempfile.mkdtemp(prefix="client_"))
    tmp_file = tmp_dir / filename
    orig_saved = False
    try:
        tmp_file.write_bytes(data)
        started = time.time()

        out_dir.mkdir(parents=True, exist_ok=True)

        orig_js = out_dir / "original.js"
        tmp_orig = out_dir / "original.js.tmp"
        shutil.copyfile(tmp_file, tmp_orig)
        os.replace(tmp_orig, orig_js)
        orig_saved = True

        entry_text = data.decode("utf-8", errors="ignore")
        chunk_urls = list(html_chunks or []) + _discover_bundle_chunks(entry_text, url)
        saved_chunks = _download_chunks(chunk_urls, out_dir, url)
        if saved_chunks:
            print(f"    Cached {len(saved_chunks)} auxiliary chunk(s) in {out_dir / 'chunks'}")

        modded = run_auto_port(
            out_dir,
            bundle_url=url,
            chunks_dir=out_dir / "chunks",
            version=target_version,
            skip_runtime=skip_runtime,
        )
        if not modded:
            raise RuntimeError(f"auto-port did not produce mope_full.js for {filename}")

        elapsed = time.time() - started
        files = sorted(p.relative_to(out_dir).as_posix() for p in out_dir.rglob("*.js"))
        ep_sha = _engine_port_sha256()
        _write_json_atomic(
            out_dir / "_meta.json",
            {
                "filename": filename,
                "url": url,
                "sha256_original": digest,
                "size_original": len(data),
                "downloaded_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                "elapsed_seconds": round(elapsed, 1),
                "files": files,
                "chunks": saved_chunks,
                "modded_file": modded.name,
                "status": "ok",
                "engine_port_sha256": ep_sha,
            },
        )

        print(f"    Done in {elapsed:.1f}s — {out_dir}")
        return filename
    except Exception as e:
        print(f"[!] Processing failed for {filename}: {e}")
        if orig_saved:
            _mark_patch_failed(out_dir, filename, url, data, None, e)
            print(f"    original.js preserved in {out_dir} (status=patch_failed).")
        elif out_dir.exists():
            shutil.rmtree(out_dir, ignore_errors=True)
        return None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

def repatch_script(
    filename: str,
    fallback_url: str | None = None,
    html_chunks: list[str] | None = None,
    target_version: str | None = None,
    skip_runtime: bool = False,
) -> str | None:

    out_dir = script_out_dir(filename)
    orig_js = out_dir / "original.js"
    if not orig_js.exists() or orig_js.stat().st_size == 0:
        return None

    meta_file = out_dir / "_meta.json"
    existing_meta = _load_json_safe(meta_file) or {}
    bundle_url = existing_meta.get("url") or fallback_url
    orig_bytes = orig_js.read_bytes()
    started = time.time()
    try:
        if bundle_url:
            entry_text = orig_bytes.decode("utf-8", errors="ignore")
            chunk_urls = list(html_chunks or []) + _discover_bundle_chunks(entry_text, bundle_url)
            saved_chunks = _download_chunks(chunk_urls, out_dir, bundle_url)
        else:
            chunks_dir = out_dir / "chunks"
            saved_chunks = sorted(p.name for p in chunks_dir.glob("*.js")) if chunks_dir.is_dir() else []

        modded = run_auto_port(
            out_dir,
            bundle_url=bundle_url,
            chunks_dir=out_dir / "chunks",
            version=target_version,
            skip_runtime=skip_runtime,
        )
        if not modded:
            raise RuntimeError(f"auto-port did not produce mope_full.js for {filename}")

        elapsed = time.time() - started
        files = sorted(p.relative_to(out_dir).as_posix() for p in out_dir.rglob("*.js"))
        meta_payload = {
            "filename": filename,
            "url": bundle_url,
            "sha256_original": existing_meta.get("sha256_original") or sha256_bytes(orig_bytes),
            "size_original": existing_meta.get("size_original") or len(orig_bytes),
            "downloaded_at": existing_meta.get("downloaded_at") or time.strftime("%Y-%m-%d %H:%M:%S"),
            "repatched_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "elapsed_seconds": round(elapsed, 1),
            "files": files,
            "chunks": saved_chunks,
            "modded_file": modded.name,
            "status": "ok",
            "engine_port_sha256": _engine_port_sha256(),
        }
        _write_json_atomic(meta_file, meta_payload)
        print(f"    Re-patched in {elapsed:.1f}s — {out_dir}")
        return filename
    except Exception as e:
        print(f"[!] Re-patching failed for {filename} (original.js preserved): {e}")
        _mark_patch_failed(out_dir, filename, bundle_url, orig_bytes, existing_meta, e)
        return None

def _load_detect_report(report_json_path: Path) -> dict:

    return _load_json_safe(report_json_path) or {}

def _flatten_symbols(syms: dict, prefix: str = "") -> dict[str, str]:
    flat: dict[str, str] = {}
    for k, v in (syms or {}).items():
        path = f"{prefix}.{k}" if prefix else str(k)
        if isinstance(v, dict):
            flat.update(_flatten_symbols(v, path))
        else:
            flat[path] = json.dumps(v, sort_keys=True) if isinstance(v, (list, dict)) else str(v)
    return flat

def diff_reports(prev_report: dict | None, curr_report: dict, filename: str, orig_size: int) -> dict:

    curr_syms = _flatten_symbols(curr_report.get("symbols") or {})
    prev_syms = _flatten_symbols((prev_report or {}).get("symbols") or {}) if prev_report else {}

    changed_symbols: list[dict] = []
    if prev_report:
        for key in sorted(set(curr_syms) | set(prev_syms)):
            old_v = prev_syms.get(key)
            new_v = curr_syms.get(key)
            if old_v != new_v:
                changed_symbols.append({"symbol": key, "old": old_v, "new": new_v})

    prev_fb = set((prev_report or {}).get("fallbacks") or []) if prev_report else set()
    curr_fb = set(curr_report.get("fallbacks") or [])
    new_fallbacks = sorted(curr_fb - prev_fb)
    resolved_fallbacks = sorted(prev_fb - curr_fb) if prev_report else []

    prev_caps = (prev_report or {}).get("caps") or {}
    curr_caps = curr_report.get("caps") or {}
    newly_degraded_caps = sorted(
        k for k, v in curr_caps.items() if not v and (prev_caps.get(k, True) if prev_report else True)
    )

    prev_size = (prev_report or {}).get("original_size") if prev_report else None
    size_delta = (orig_size - prev_size) if isinstance(prev_size, int) and orig_size > 0 else None

    curr_caps = curr_report.get("caps") or {}
    caps_ok = sum(1 for v in curr_caps.values() if v)
    caps_total = len(curr_caps)
    diff = {
        "bundle_filename": filename,
        "prev_filename": (prev_report or {}).get("bundle_filename") if prev_report else None,
        "original_size": orig_size,
        "size_delta": size_delta,
        "changed_symbols": changed_symbols,
        "new_fallbacks": new_fallbacks,
        "resolved_fallbacks": resolved_fallbacks,
        "newly_degraded_caps": newly_degraded_caps,
        "degraded_caps": curr_report.get("degraded_caps") or [k for k, v in curr_caps.items() if not v],
        "caps_ok": caps_ok,
        "caps_total": caps_total,
        "detection_mode": curr_report.get("detection_mode"),
        "syntax_ok": curr_report.get("syntax_ok"),
        "runtime_ok": curr_report.get("runtime_ok"),
        "has_changes": bool(
            changed_symbols
            or new_fallbacks
            or resolved_fallbacks
            or newly_degraded_caps
            or (prev_report and prev_report.get("bundle_filename") != filename)
        ),
    }
    return diff

def _format_diff_summary(diff: dict, failed_error: str | None = None) -> str:
    lines: list[str] = []
    fn = diff.get("bundle_filename") or "?"
    prev_fn = diff.get("prev_filename")
    header = f"[Xeno Tracker] {fn}"
    if prev_fn and prev_fn != fn:
        header += f" (prev: {prev_fn})"
    if failed_error:
        header += " — FAILED"
    lines.append(header)

    sz = diff.get("original_size") or 0
    delta = diff.get("size_delta")
    delta_str = f" ({delta:+,} bytes)" if isinstance(delta, int) else ""
    caps_total = diff.get("caps_total") or 0
    caps_str = f" | caps: {diff.get('caps_ok', 0)}/{caps_total} OK" if caps_total else ""
    lines.append(f"  size: {sz:,} bytes{delta_str} | mode: {diff.get('detection_mode') or '?'}{caps_str}")
    lines.append(f"  syntax: {diff.get('syntax_ok')} | runtime: {diff.get('runtime_ok')}")

    if failed_error:
        lines.append(f"  error: {failed_error}")
    if diff.get("changed_symbols"):
        sample = ", ".join(f"{c['symbol']}:{c['old']}->{c['new']}" for c in diff["changed_symbols"][:8])
        more = f" (+{len(diff['changed_symbols']) - 8} more)" if len(diff["changed_symbols"]) > 8 else ""
        lines.append(f"  changed symbols ({len(diff['changed_symbols'])}): {sample}{more}")
    if diff.get("new_fallbacks"):
        lines.append(f"  NEW fallbacks: {', '.join(diff['new_fallbacks'])}")
    if diff.get("resolved_fallbacks"):
        lines.append(f"  resolved fallbacks: {', '.join(diff['resolved_fallbacks'])}")
    if diff.get("newly_degraded_caps") or diff.get("degraded_caps"):
        lines.append(f"  degraded caps: {', '.join(diff.get('degraded_caps') or diff.get('newly_degraded_caps') or [])}")
    return "\n".join(lines)

def send_deployed_webhook(new_version: str) -> bool:
    message = f"Xeno updated to latest version and client: {new_version}"
    sent = False

    if DISCORD_WEBHOOK_URL:
        try:
            payload = (
                {"content": message}
                if "discord" in DISCORD_WEBHOOK_URL.lower()
                else {"content": message, "text": message, "version": new_version}
            )
            resp = HTTP_SESSION.post(DISCORD_WEBHOOK_URL, json=payload, timeout=10)
            resp.raise_for_status()
            print(f"    [+] Discord webhook notified: {message}")
            sent = True
        except Exception as exc:
            print(f"    [!] Discord webhook alert failed: {exc}")

    if XENO_TG_BOT_TOKEN and XENO_TG_CHAT_ID:
        try:
            tg_url = f"https://api.telegram.org/bot{XENO_TG_BOT_TOKEN}/sendMessage"
            HTTP_SESSION.post(
                tg_url,
                json={"chat_id": XENO_TG_CHAT_ID, "text": message},
                timeout=10,
            )
            sent = True
        except Exception as exc:
            print(f"    [!] Telegram alert failed: {exc}")

    return sent

def git_commit_and_push(new_version: str) -> bool:
    if not (BASE_DIR / ".git").exists():
        print("    [!] Skipping git push: no .git directory found")
        return False
    try:
        subprocess.run(
            ["git", "add", "mope_full.js", "version.json", "extension"],
            cwd=str(BASE_DIR),
            check=True,
        )
        diff_res = subprocess.run(
            ["git", "diff", "--cached", "--quiet"],
            cwd=str(BASE_DIR),
        )
        if diff_res.returncode == 0:
            print("    Git working tree unchanged; nothing to push.")
            return False
        subprocess.run(
            ["git", "commit", "-m", f"chore: deploy Xeno Modpack {new_version}"],
            cwd=str(BASE_DIR),
            check=True,
        )
        subprocess.run(["git", "push"], cwd=str(BASE_DIR), check=True)
        print(f"    [+] Pushed Xeno Modpack {new_version} to GitHub.")
        return True
    except Exception as exc:
        print(f"    [!] Git commit/push failed: {exc}")
        return False

def _record_and_alert_report(out_dir: Path, filename: str, orig_size: int, failed_error: str | None = None) -> None:
    curr_report = _load_detect_report(out_dir / "_autoport_report.json")
    curr_report["bundle_filename"] = filename
    curr_report["original_size"] = orig_size
    prev_report = _load_json_safe(LAST_REPORT_FILE)

    diff = diff_reports(prev_report, curr_report, filename, orig_size)
    summary = _format_diff_summary(diff, failed_error=failed_error)
    print(summary)

    if not failed_error:
        _write_json_atomic(LAST_REPORT_FILE, curr_report)

def _print_detect_summary(out_dir: Path, filename: str, size: int) -> None:

    report = _load_detect_report(out_dir / "_autoport_report.json")
    syms = report.get("symbols") or {}

    g    = syms.get("game_obj") or "?"
    ds   = syms.get("entity_map_cls") or "?"
    cam  = syms.get("cam") or {}
    gp   = syms.get("game") or {}
    chat = syms.get("chat") or {}
    ent  = syms.get("entity") or {}
    skin = syms.get("skin") or {}
    ml   = syms.get("movlock") or {}
    mm   = syms.get("minimap") or {}
    sp   = syms.get("spec") or {}
    caps = report.get("caps") or {}
    mode = report.get("detection_mode") or "?"
    extra_chunks = report.get("extra_chunks_count", 0)
    fallbacks = report.get("fallbacks") or []
    ok = bool(report.get("ok"))

    def _v(d: dict, key: str) -> str:
        val = d.get(key)
        return "?" if val is None else str(val)

    print("=== AUTO-DETECT REPORT ===")
    print(f"bundle: {filename}  ({size:,} bytes)  mode={mode}  extra_chunks={extra_chunks}")
    if caps:
        print("caps: " + "  ".join(f"{k}={'OK' if v else 'OFF'}" for k, v in caps.items()))
    print(f"game obj: {g}  entity map: {ds}")
    print(
        f"cam: sizeVec={_v(cam, 'sizeVec')}  left={_v(cam, 'left')}  "
        f"right={_v(cam, 'right')}  top={_v(cam, 'top')}  bottom={_v(cam, 'bottom')}"
    )
    print(
        f"props: camera={g}.{_v(gp, 'camera')}  loop={g}.{_v(gp, 'loop')}  "
        f"map={g}.{_v(gp, 'map')}  settings={g}.{_v(gp, 'settings')}  "
        f"net={g}.{_v(gp, 'network')}  player={g}.{_v(gp, 'player')}  "
        f"config={g}.{_v(gp, 'config')}  playerId={g}.{_v(gp, 'playerId')}  "
        f"setPlayer={g}.{_v(gp, 'setPlayer')}  minimap={g}.{_v(gp, 'minimap')}"
    )
    print(f"chat: sendFn={g}.{_v(gp, 'network')}.{_v(chat, 'sendFn')}  pkt={_v(chat, 'pkt')}  key={_v(chat, 'key')}")
    print(
        f"entity: resDot={_v(ent, 'resDot')}  badge={_v(ent, 'badge')}  "
        f"animUpdate={_v(ent, 'animUpdate')}  holeVis={_v(ent, 'holeVis')}  "
        f"opacity={_v(ent, 'opacityGetter')}  diveAlpha={_v(ent, 'divingAlphaGetter')}  "
        f"entTick={_v(ent, 'entTick')}  baseFields={_v(ent, 'baseFieldsCount')}"
    )
    print(
        f"skin: wb={_v(skin, 'wbCls')}  skinPath={_v(skin, 'skinPath')}  "
        f"species={_v(skin, 'speciesEnum')}  texLoad={_v(skin, 'texLoad')}  "
        f"hud={_v(skin, 'hudState')}  fbPath={_v(skin, 'fbPathFn')}  "
        f"unload={_v(skin, 'skinUnloadFn')}"
    )
    print(
        f"movlock: input={g}.{_v(ml, 'input')}  movLock={g}.{_v(ml, 'movLock')}  "
        f"sendPtr={_v(ml, 'sendPtr')}  rateFn={_v(ml, 'rateFn')}  "
        f"ptrNextAt={_v(ml, 'ptrNextAt')}  ptrPos={_v(ml, 'ptrPos')}  "
        f"screenToWorld={_v(ml, 'screenToWorld')}  "
        f"ptrPrev=({_v(ml, 'ptrPrevX')},{_v(ml, 'ptrPrevY')})  "
        f"lockPkt={_v(ml, 'lockPkt')}({_v(ml, 'lockKey')})  "
        f"ptrPkt={_v(ml, 'ptrPkt')}({_v(ml, 'ptrXKey')},{_v(ml, 'ptrYKey')})"
    )
    print(
        f"minimap: prop={g}.{_v(mm, 'prop')}  worldToMinimap={_v(mm, 'worldToMinimap')}  "
        f"tex={_v(mm, 'tex')}"
    )
    print(
        f"spec: reader={_v(sp, 'readerCls')}  batch={_v(sp, 'batchFn')}  "
        f"uc={_v(sp, 'ucCls')}  bd={_v(sp, 'bdCls')}  jd={_v(sp, 'jdCls')}  net={_v(sp, 'netCls')}  "
        f"sendStatic={_v(sp, 'sendStaticFn')}  "
        f"rawWs={_v(sp, 'rawWs')}  subproto={_v(sp, 'subprotoFn')}  screen={_v(sp, 'screenState')}  "
        f"pkts=(vp:{_v(sp, 'viewportPkt')},spec:{_v(sp, 'specPkt')},leaveSpec:{_v(sp, 'leaveSpecPkt')},"
        f"lb:{_v(sp, 'lbPkt')},cam:{_v(sp, 'camPkt')},batch:{_v(sp, 'batchPkt')},"
        f"c:{_v(sp, 'createPkt')},s:{_v(sp, 'syncPkt')},d:{_v(sp, 'destroyPkt')},"
        f"pong:{_v(sp, 'pongPkt')},chal:{_v(sp, 'chalPkt')},chalAns:{_v(sp, 'chalAnsPkt')})"
    )
    print(
        f"features: underwaterVis={'OK' if caps.get('showUnderwaterAnimals') else 'OFF'}  "
        f"holeVis={'OK' if caps.get('showHoleAnimals') else 'OFF'}  "
        f"top1Spec={'OK' if (caps.get('top1Dot') and caps.get('spectate')) else 'OFF'}  "
        f"skinUnload={'OK' if skin.get('skinUnloadFn') else 'FALLBACK'}  "
        f"arenaHudFlush={'OK' if caps.get('tps') else 'BASIC'}"
    )
    out_bytes = report.get("output_bytes")
    out_bytes_str = f"{out_bytes:,}" if isinstance(out_bytes, int) else "?"
    print(
        f"verify: syntax={report.get('syntax_ok')}  runtime={report.get('runtime_ok')}  "
        f"out_bytes={out_bytes_str}"
    )
    import_rewrites = report.get("import_rewrites")
    if import_rewrites is not None:
        if import_rewrites > 0:
            print(f"imports: Patched {import_rewrites} paths → absolute mope.io URLs.")
        else:
            print("imports: None found — assuming already absolute.")
    if report.get("idempotency_stripped"):
        print(f"idempotency: removed prior mod payload at offset {report.get('idempotency_offset')}.")
    if fallbacks:
        print(f"MISSING ANCHORS: {', '.join(fallbacks)}")
    elif ok:
        print("OK all critical fields passed")
    else:
        print("WARNING: report missing or incomplete — check _autoport_report.json")
    print("==========================")

def _is_repo_up_to_date(filename: str) -> bool:
    if not FULL_JS.is_file() or FULL_JS.stat().st_size == 0 or not VERSION_FILE.is_file():
        return False
    ver_data = _load_json_safe(VERSION_FILE)
    if not ver_data:
        return False
    if ver_data.get("bundle_filename") != filename:
        return False
    current_ep_sha = _engine_port_sha256()
    if current_ep_sha and ver_data.get("engine_port_sha256") != current_ep_sha:
        return False
    if ver_data.get("sha256_client") != sha256_file(FULL_JS):
        return False
    return True

def check_once(
    defer_notify: bool = False,
    git_push: bool = False,
    skip_runtime: bool = False,
) -> dict:
    html, not_modified = fetch_page_conditional(TARGET_URL)
    if not_modified:
        print("    Page HTML unchanged (304 Not Modified — using cached asset graph).")
    main_url, html_chunks = extract_asset_graph(html, TARGET_URL)

    processed: list[str] = []
    skipped:   list[str] = []
    generated_extensions: list[str] = []
    deployed_version: str | None = None

    if main_url:
        filename = Path(urlparse(main_url).path).name
        if _is_repo_up_to_date(filename):
            skipped.append(filename)
            print(f"    Already up to date (version.json + mope_full.js): {filename}")
            ext_dir = _ensure_extension_for_current(main_url, filename)
            if ext_dir:
                generated_extensions.append(ext_dir.name)
            return {
                "checked_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                "found_urls": [main_url],
                "processed": processed,
                "skipped": skipped,
                "extensions": generated_extensions,
                "deployed_version": deployed_version,
            }

        cache_state = inspect_cached_bundle(filename)
        if cache_state == "up_to_date":
            skipped.append(filename)
            print(f"    Already up to date: {filename}")
            ext_dir = _ensure_extension_for_current(main_url, filename)
            if ext_dir:
                generated_extensions.append(ext_dir.name)
        elif cache_state == "patch_failed":
            skipped.append(filename)
        elif cache_state == "repatch":
            prev_ver, next_ver = _compute_next_version()
            name = repatch_script(
                filename,
                fallback_url=main_url,
                html_chunks=html_chunks,
                target_version=next_ver,
                skip_runtime=skip_runtime,
            )
            out_dir = script_out_dir(filename)
            orig = out_dir / "original.js"
            size = orig.stat().st_size if orig.exists() else 0
            orig_sha = sha256_file(orig) if orig.is_file() else None
            if name:
                processed.append(name)
                _print_detect_summary(out_dir, name, size)
                _record_and_alert_report(out_dir, name, size)
                patched = out_dir / "mope_full.js"
                ext_dir = generate_extension_folder(
                    patched if patched.is_file() else FULL_JS,
                    bundle_url=main_url,
                    filename=name,
                    version=next_ver,
                    previous_version=prev_ver,
                    orig_sha256=orig_sha,
                )
                generated_extensions.append(ext_dir.name)
                deployed_version = next_ver
            else:
                meta = _load_json_safe(out_dir / "_meta.json") or {}
                _record_and_alert_report(out_dir, filename, size, failed_error=meta.get("error") or "repatch failed")
        else:
            prev_ver, next_ver = _compute_next_version()
            name = process_script(
                main_url,
                html_chunks=html_chunks,
                target_version=next_ver,
                skip_runtime=skip_runtime,
            )
            out_dir = script_out_dir(filename)
            orig = out_dir / "original.js"
            size = orig.stat().st_size if orig.exists() else 0
            orig_sha = sha256_file(orig) if orig.is_file() else None
            if name:
                processed.append(name)
                _print_detect_summary(out_dir, name, size)
                _record_and_alert_report(out_dir, name, size)
                patched = out_dir / "mope_full.js"
                ext_dir = generate_extension_folder(
                    patched if patched.is_file() else FULL_JS,
                    bundle_url=main_url,
                    filename=name,
                    version=next_ver,
                    previous_version=prev_ver,
                    orig_sha256=orig_sha,
                )
                generated_extensions.append(ext_dir.name)
                deployed_version = next_ver
            else:
                meta = _load_json_safe(out_dir / "_meta.json") or {}
                _record_and_alert_report(out_dir, filename, size, failed_error=meta.get("error") or "patch failed")

    if deployed_version:
        _write_json_atomic(
            DEPLOY_STATE_FILE,
            {
                "deployed": True,
                "version": deployed_version,
                "bundle_url": main_url,
                "notified": False,
                "deployed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            },
        )
        if git_push:
            pushed = git_commit_and_push(deployed_version)
            if not pushed and (BASE_DIR / ".git").exists():
                print("    [!] Skipping Discord notification because git push did not succeed.")
                return {
                    "checked_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                    "found_urls": [main_url] if main_url else [],
                    "processed": processed,
                    "skipped": skipped,
                    "extensions": generated_extensions,
                    "deployed_version": deployed_version,
                }
        if not defer_notify:
            if send_deployed_webhook(deployed_version):
                _write_json_atomic(
                    DEPLOY_STATE_FILE,
                    {
                        "deployed": True,
                        "version": deployed_version,
                        "bundle_url": main_url,
                        "notified": True,
                        "deployed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    },
                )

    return {
        "checked_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "found_urls": [main_url] if main_url else [],
        "processed": processed,
        "skipped": skipped,
        "extensions": generated_extensions,
        "deployed_version": deployed_version,
    }

def _build_extension_from_latest_cache(skip_runtime: bool = False) -> Path:

    ensure_storage()
    latest_meta: dict = {}
    latest_mtime = -1.0
    for meta_p in STORAGE_DIR.glob("*/_meta.json"):
        data = _load_json_safe(meta_p)
        if data and data.get("filename"):
            mt = meta_p.stat().st_mtime
            if mt > latest_mtime:
                latest_mtime = mt
                latest_meta = data

    prev_ver, next_ver = _compute_next_version()
    current_ep_sha = _engine_port_sha256()
    cached_fn = latest_meta.get("filename")
    if cached_fn:
        orig_js = script_out_dir(cached_fn) / "original.js"
        needs_repatch = (
            not FULL_JS.is_file()
            or FULL_JS.stat().st_size == 0
            or latest_meta.get("status") != "ok"
            or (current_ep_sha and current_ep_sha != latest_meta.get("engine_port_sha256"))
        )
        if needs_repatch and orig_js.is_file() and orig_js.stat().st_size > 0:
            print(f"    [!] Detected updated engine_port.py or stale cache — re-patching {cached_fn} before building extension...")
            repatched = repatch_script(
                cached_fn,
                fallback_url=latest_meta.get("url"),
                target_version=next_ver,
                skip_runtime=skip_runtime,
            )
            if not repatched:
                raise RuntimeError(f"Re-patch failed for {cached_fn}; extension not built")

    if not FULL_JS.is_file() or FULL_JS.stat().st_size == 0:
        raise FileNotFoundError(f"mope_full.js not found at {FULL_JS}")
    return generate_extension_folder(
        FULL_JS,
        bundle_url=latest_meta.get("url"),
        filename=latest_meta.get("filename"),
        version=next_ver,
        previous_version=prev_ver,
        orig_sha256=latest_meta.get("sha256_original"),
    )

def main() -> None:
    parser = argparse.ArgumentParser(description="Mope.io Engine Tracker + Extension Builder")
    parser.add_argument("--once", action="store_true", help="Run a single poll/patch cycle and exit")
    parser.add_argument("--build-extension", action="store_true", help="Generate/update Xeno Modpack extension folder from current mope_full.js and exit")
    parser.add_argument("--skip-runtime", action="store_true", help="Skip Playwright runtime check during engine_port.py")
    parser.add_argument("--git-push", action="store_true", help="Commit and push deployed mope_full.js, version.json, and extension/ to GitHub before notifying")
    parser.add_argument("--defer-notify", action="store_true", help="Record deployed version without sending Discord webhook immediately")
    parser.add_argument("--notify-deployed", action="store_true", help="Send Discord webhook for the pending deployed version recorded by --defer-notify")
    args = parser.parse_args()

    ensure_storage()
    if args.notify_deployed:
        state = _load_json_safe(DEPLOY_STATE_FILE) or {}
        ver = state.get("version") or ((_load_json_safe(VERSION_FILE) or {}).get("version"))
        if state.get("deployed") and not state.get("notified") and ver:
            if send_deployed_webhook(str(ver)):
                state["notified"] = True
                _write_json_atomic(DEPLOY_STATE_FILE, state)
        else:
            print("No unnotified deployment pending.")
        return

    if args.build_extension:
        ext_dir = _build_extension_from_latest_cache(skip_runtime=args.skip_runtime)
        print(f"Done: {ext_dir}")
        return

    auto_git_push = args.git_push or (os.environ.get("XENO_AUTO_GIT_PUSH", "").strip() in ("1", "true", "yes"))

    print(f"Mope.io Engine Tracker started. Data: {STORAGE_DIR.resolve()}")
    print("Polls mope.io, saves original.js + chunks + xeno-patched mope_full.js + GitHub extension folder.")
    if not args.once:
        print(f"Polling interval: {CHECK_INTERVAL_SECONDS // 60} min. Ctrl+C to exit.\n")

    while True:
        try:
            result = check_once(
                defer_notify=args.defer_notify,
                git_push=auto_git_push,
                skip_runtime=args.skip_runtime,
            )
            ts = result["checked_at"]
            print(
                f"[{ts}] found {len(result['found_urls'])} asset(s), "
                f"patched {len(result['processed'])}, "
                f"skipped {len(result['skipped'])}"
            )
            for name in result["processed"]:
                print(f"    -> {name}")
            for ext in result.get("extensions") or []:
                print(f"    -> extension: {ext}")
        except requests.exceptions.RequestException as e:
            print(f"[!] Network error: {e}")
        except Exception as e:
            print(f"[!] Processing error: {e}")

        if args.once:
            break
        print(f"--- Sleeping {CHECK_INTERVAL_SECONDS // 60} min ---\n")
        time.sleep(CHECK_INTERVAL_SECONDS)

if __name__ == "__main__":
    main()
