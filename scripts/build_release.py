#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
"""Build the version-named Axiom portable release zip (stdlib only).

Usage: python scripts/build_release.py [--version 0.5.4] [--out-dir release]
The archive has one top-level directory named Axiom-<version>/. It contains
bundled Node, portable Python, all app/plugin/runtime files and tests, but
never data/, logs/, workspaces/, docs/, release/ or browser user data.
The separately published optional Dots plugin is excluded by default; set
AXIOM_INCLUDE_DOTS=1 only for a deliberately bundled local build.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
import time
import zipfile

ROOT = Path(__file__).resolve().parent.parent
TOP_DIRS = ["assets", "node_modules", "plugins", "public", "scripts", "server", "templates", "tests", "tools", "vendor", "web"]
TOP_FILES = ["browser-address.mjs", "install.cmd", "install.ps1", "LICENSE", "main.mjs", "NOTICE", "package-lock.json", "package.json", "preload.cjs", "start.cmd", "start.ps1", "stop.cmd", "stop.ps1", "THIRD_PARTY_NOTICES.md"]
EXTRA_DIRS = [".runtime/venv", ".runtime/python"]
NODE_SRC = Path(os.environ.get("AXIOM_NODE_EXE", r"C:\Program Files\nodejs\node.exe"))
VENS = [".runtime/venv", "tools/rf-sim/venv", "tools/engineering-skills/venv", "vendor/sculta-rattle/.venv", "tools/rea-aegis/.venv"]
SENTINEL_HOME = r"C:\__AXIOM_PORTABLE_PYTHON_UNPACK_FIRST__\python"
SENTINEL_EXE = SENTINEL_HOME + r"\python.exe"
EXCLUDE_DIR_NAMES = {"__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".git"}
EXCLUDE_FILE_NAMES = {".DS_Store", "Thumbs.db"}
EXCLUDE_SUFFIXES = (".pyc", ".pyo")
OPTIONAL_DOTS_DIR = "plugins/axiom-dots/"
OPTIONAL_DOTS_TEST = "tests/dots-supervisor.test.mjs"
INCLUDE_OPTIONAL_DOTS = os.environ.get("AXIOM_INCLUDE_DOTS") == "1"

def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()

def excluded(rel: PurePosixPath) -> bool:
    if any(part in EXCLUDE_DIR_NAMES for part in rel.parts):
        return True
    if rel.name in EXCLUDE_FILE_NAMES or rel.name.endswith(EXCLUDE_SUFFIXES):
        return True
    return False

def portable_cfg_text(rel: str, original: str) -> str:
    lines = original.splitlines()
    out = []
    for line in lines:
        if re.match(r"^\s*home\s*=", line):
            out.append("home = " + SENTINEL_HOME)
        elif re.match(r"^\s*executable\s*=", line):
            out.append("executable = " + SENTINEL_EXE)
        elif re.match(r"^\s*command\s*=", line):
            out.append("command = rewritten automatically by Axiom on first start")
        else:
            out.append(line)
    # Make sure keys exist even if a manually edited cfg lacked one.
    keys = {re.sub(r"\s*=.*$", "", x).strip() for x in out if "=" in x}
    if "home" not in keys:
        out.append("home = " + SENTINEL_HOME)
    if "executable" not in keys:
        out.append("executable = " + SENTINEL_EXE)
    return "\n".join(out) + "\n"

def collect() -> list[tuple[Path, str, str | None]]:
    """Return (source, archive member name for the full top-level layout, transform)."""
    entries: list[tuple[Path, str, str | None]] = []
    missing = []
    for name in TOP_DIRS:
        p = ROOT / name
        if not p.is_dir():
            missing.append(name)
            continue
        for dp, dns, fns in os.walk(p):
            dns[:] = sorted(d for d in dns if d not in EXCLUDE_DIR_NAMES)
            for fn in sorted(fns):
                src = Path(dp) / fn
                rel = src.relative_to(ROOT).as_posix()
                if not INCLUDE_OPTIONAL_DOTS and (rel == OPTIONAL_DOTS_TEST or rel.startswith(OPTIONAL_DOTS_DIR)):
                    continue
                if excluded(PurePosixPath(rel)):
                    continue
                if src.is_symlink():
                    raise RuntimeError("Refusing symlink in release input: " + rel)
                entries.append((src, rel, None))
    for name in TOP_FILES:
        p = ROOT / name
        if not p.is_file():
            missing.append(name)
            continue
        entries.append((p, name, None))
    for name in EXTRA_DIRS:
        p = ROOT / name
        if not p.is_dir():
            missing.append(name)
            continue
        for dp, dns, fns in os.walk(p):
            dns[:] = sorted(d for d in dns if d not in EXCLUDE_DIR_NAMES)
            for fn in sorted(fns):
                src = Path(dp) / fn
                rel = src.relative_to(ROOT).as_posix()
                if excluded(PurePosixPath(rel)):
                    continue
                if src.is_symlink():
                    raise RuntimeError("Refusing symlink in release input: " + rel)
                transform = None
                if rel.endswith("/pyvenv.cfg"):
                    transform = "portable_cfg"
                entries.append((src, rel, transform))
    if missing:
        raise SystemExit("Missing expected release inputs: " + ", ".join(missing))
    # A canonical per-file order (top-level paths already sorted enough; sort by relative name).
    wanted_cfgs = {v + "/pyvenv.cfg" for v in VENS}
    entries = [(s, r, "portable_cfg" if r in wanted_cfgs else t) for s, r, t in entries]
    entries.sort(key=lambda x: x[1])
    return entries

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"])
    ap.add_argument("--out-dir", default=str(ROOT / "release"))
    args = ap.parse_args()
    version = args.version
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    base = "Axiom-" + version
    final_zip = out_dir / (base + ".zip")
    partial = out_dir / (base + ".zip.partial")
    release_readme = out_dir / (base + "-README.md")
    if not release_readme.is_file():
        raise SystemExit("Missing distribution README: " + str(release_readme))
    if not NODE_SRC.is_file():
        raise SystemExit("Missing build Node executable: " + str(NODE_SRC))
    entries = collect()
    # Confirm exactly the five expected venv configs will be made portable.
    cfg_rels = sorted(rel for src, rel, tr in entries if tr == "portable_cfg")
    if cfg_rels != sorted(x + "/pyvenv.cfg" for x in VENS):
        raise SystemExit("Unexpected venv config set: " + repr(cfg_rels))
    if partial.exists():
        partial.unlink()
    started = time.time()
    total_uncompressed = 0
    written = 0
    try:
        with zipfile.ZipFile(partial, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as zf:
            # Explicit top folder entry, for archivers that expect directory entries.
            topinfo = zipfile.ZipInfo(base + "/")
            topinfo.external_attr = 0o40775 << 16
            zf.writestr(topinfo, b"")
            def add_bytes(member: str, data: bytes, date_time):
                zi = zipfile.ZipInfo(member, date_time=date_time)
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o100644 << 16
                zf.writestr(zi, data)
            for src, rel, transform in entries:
                member = base + "/" + rel
                if transform == "portable_cfg":
                    orig = src.read_text(encoding="utf-8")
                    data = portable_cfg_text(rel, orig).encode("utf-8")
                    add_bytes(member, data, time.localtime(src.stat().st_mtime)[:6])
                else:
                    zf.write(src, member)
                total_uncompressed += src.stat().st_size
                written += 1
            # Clean distribution README at the archive root.
            readme_data = release_readme.read_bytes()
            add_bytes(base + "/README.md", readme_data, time.localtime(release_readme.stat().st_mtime)[:6])
            written += 1
            # Bundled Node (so start.ps1 can prepend .runtime\node when the host has no Node).
            ndata = NODE_SRC.read_bytes()
            add_bytes(base + "/.runtime/node/node.exe", ndata, time.localtime(NODE_SRC.stat().st_mtime)[:6])
            total_uncompressed += len(ndata)
            written += 1
            # Compact machine-readable build manifest inside the archive.
            manifest = {"name": "Axiom", "version": version, "buildTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "files": written, "optionalDotsIncluded": INCLUDE_OPTIONAL_DOTS, "portablePythonPlaceholder": SENTINEL_HOME, "node": "v26.13.1", "note": "Start with start.cmd; Axiom rewrites the five venv pyvenv.cfg files to this extracted folder's .runtime/python."}
            add_bytes(base + "/PACKAGE-INFO.json", (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"), time.gmtime()[:6])
            written += 1
        # CRC verification over every compressed member.
        with zipfile.ZipFile(partial) as zf:
            bad = zf.testzip()
            if bad:
                raise SystemExit("CRC failure in " + bad)
            names = zf.namelist()
        bad_prefix = [n for n in names if not n.startswith(base + "/")]
        if bad_prefix:
            raise SystemExit("Non-versioned top-level members: " + repr(bad_prefix[:5]))
        # Defensive sensitive-path checks (top-level only; no user data in package).
        # Check only top-level paths: dependency packages legitimately ship test data directories.
        forbidden_prefixes = ("data/", "logs/", "workspaces/", "docs/", "release/", ".runtime/electron-user-data/", ".runtime/offline/", ".runtime/tmp/", ".runtime/relvenv-test/")
        for n in names:
            rel = n[len(base) + 1:] if n.startswith(base + "/") else n
            if rel.startswith(forbidden_prefixes):
                raise SystemExit("Forbidden top-level path in archive: " + n)
        os.replace(partial, final_zip)
    finally:
        if partial.exists():
            try: partial.unlink()
            except OSError: pass
    zsize = final_zip.stat().st_size
    digest = sha256_file(final_zip)
    (out_dir / (base + ".zip.sha256.txt")).write_text(digest + "  " + final_zip.name + "\n", encoding="utf-8")
    report = {"schema": 1, "name": "Axiom", "version": version, "archive": final_zip.name, "topLevelDirectory": base, "sizeBytes": zsize, "sha256": digest, "members": written, "uncompressedBytes": total_uncompressed, "crcVerified": True, "portable": {"node": ".runtime/node/node.exe", "nodeVersion": "v26.13.1", "pythonHome": ".runtime/python", "pythonVersion": "3.12.10", "venvConfigsRewrittenOnFirstStart": [x + "/pyvenv.cfg" for x in VENS]}, "excludedTopLevel": ["data", "logs", "workspaces", "docs", "release", ".runtime/electron-user-data", ".runtime/offline", ".runtime/tmp"], "buildSeconds": round(time.time() - started, 1)}
    (out_dir / (base + ".verification.json")).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
