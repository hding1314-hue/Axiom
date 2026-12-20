# Build REA-rust without Chinese-path linker failures (GNU ld on Windows).
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$cargo = Get-Command cargo -ErrorAction SilentlyContinue
if (-not $cargo) { $candidate = Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe"; if (Test-Path $candidate) { $cargo = Get-Item $candidate } }
if (-not $cargo) { throw "Rust/cargo not found. Install the Rust GNU toolchain or set CARGO_TARGET_DIR and build src/main.rs manually." }
$cargoExe = if ($cargo.Source) { $cargo.Source } else { $cargo.FullName }
$target = Join-Path ([IO.Path]::GetTempPath()) "axiom-rea-rust-target"
if (-not (Test-Path $target)) { New-Item -ItemType Directory -Path $target | Out-Null }
$old = $env:CARGO_TARGET_DIR
try {
  $env:CARGO_TARGET_DIR = $target
  & $cargoExe build --manifest-path (Join-Path $here "Cargo.toml") --release --offline
  if ($LASTEXITCODE -ne 0) { throw "cargo build failed ($LASTEXITCODE)" }
} finally { $env:CARGO_TARGET_DIR = $old }
Copy-Item -LiteralPath (Join-Path $target "release\rea-rust.exe") -Destination (Join-Path $here "rea-rust.exe") -Force
& (Join-Path $here "rea-rust.exe") --version
Write-Host "Built REA-rust successfully."
