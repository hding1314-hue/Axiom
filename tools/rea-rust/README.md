# REA-rust 0.1.0

`rea-rust.exe` is Axiom's **native Rust static-triage tool**. It is built from `src/main.rs` using only the Rust standard library; no network and no execution of the inspected file. It is intentionally not a full reverse-engineering engine.

## Build

- Toolchain: Rust GNU 1.100.1 (rustc/cargo) on Windows x86_64. The prebuilt `rea-rust.exe` is shipped in this folder.
- From this folder: `powershell -ExecutionPolicy Bypass -File .\build.ps1` (or `pwsh -File .\build.ps1`).
- The script uses a temporary `CARGO_TARGET_DIR`; GNU ld may fail to emit an executable under a non-ASCII workspace path.
- Direct: `cargo build --release --offline --manifest-path Cargo.toml` with `CARGO_TARGET_DIR` set to an ASCII temp path; copy `target/release/rea-rust.exe` here.

## CLI

`rea-rust.exe analyze <file> [--task triage|deep] [--max-strings 1..128] [--min-string-length 4..32] [--json]`

`--version` and `--help` are supported. Output is JSON (engine `rea-rust`, version, path, size, SHA-256, format, architecture, entropy, section/details, printable strings, observations, `handled`, `fallbackRequired`, `fallbackReasons`, `recommendedNext`, `limitations`).

## Boundaries and fallback

- Read-only. Reads at most 64 MiB for quick triage; hashes, estimates byte entropy, lists ASCII/UTF-16LE strings and parses small PE/ELF headers/sections.
- Returns `fallbackRequired=true` for task=deep, entropy >=7.2, unreadable/unsupported PE/ELF, recognized but unsupported containers (Mach-O/WASM/ZIP/GZIP/PDF/Java class), unknown format, >64 MiB or PE/ELF parse failures.
- Axiom builtin tool `rea_rust_analyze` wraps this CLI. With default `allowReaFallback=true` and fallbackRequired=true it calls enabled plugin tool `rea_inspect_artifact` (REA本体), returning `resolution: "rea-fallback"`; if plugin unavailable or fallback fails, it returns `ok:false, resolution:"unresolved"` with an actionable error. With `allowReaFallback:false`, it returns `ok:true, resolution:"native-unresolved"` and a clear incomplete message, without calling REA.
- Quick triage success is not proof of behavior, not a decompilation and not a malware verdict. Entropy and strings can be misleading.
- Provided tooling: REA official `rea-agents` 7.2.0 (`tools/rea`, no `rea setup`), `rea-aegis` 0.1.1 (`tools/rea-aegis`, read-only audit only), and the REA plugin in `plugins/rea`.
