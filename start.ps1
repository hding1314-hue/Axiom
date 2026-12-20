<#
  Axiom 桌面启动脚本：启动 Electron 独立窗口，本地服务只监听 127.0.0.1。
  用法：powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
  不改 DSH、不写系统服务/注册表；Node 与 Electron 依赖都在本目录。
#>
[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$runtimeFile = Join-Path $Root "data\runtime.json"

# Prefer the Node runtime shipped inside the portable package.
$bundledNodeDir = Join-Path $Root ".runtime\node"
if (Test-Path -LiteralPath (Join-Path $bundledNodeDir "node.exe")) {
  $env:Path = $bundledNodeDir + ";" + $env:Path
}

function Get-AeroHealth([string]$Url) {
  try {
    $h = Invoke-RestMethod -Uri ($Url.TrimEnd("/") + "/api/health") -TimeoutSec 2 -UseBasicParsing
    if ($h.ok -eq $true -and $h.name -eq "Axiom") { return $h }
  } catch { }
  return $null
}

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "没有找到 Node.js。请安装 Node.js 22 或更新版本，或使用包含 .runtime\node 的完整分发包重试。"
  exit 1
}
$nodeVersion = [string](& $node.Source -p "process.versions.node" 2>$null)
$major = 0
try { $major = [int]($nodeVersion.Trim().Split(".")[0]) } catch { }
if ($major -lt 22) {
  Write-Host ("Axiom 需要 Node.js 22 或更新版本，当前为 " + $nodeVersion.Trim() + "。")
  exit 1
}

$electron = Join-Path $Root "node_modules\electron\dist\electron.exe"
$main = Join-Path $Root "main.mjs"
if (-not (Test-Path -LiteralPath $electron) -or -not (Test-Path -LiteralPath $main)) {
  Write-Host "没有找到本目录下的 Electron 桌面运行时。请在 aeropilot 目录执行 npm install 后重试；依赖不会安装到系统盘。"
  exit 1
}

$existing = $null
if (Test-Path -LiteralPath $runtimeFile) {
  try { $existing = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json } catch { $existing = $null }
}
if ($existing -and $existing.url -and (Get-AeroHealth ([string]$existing.url))) {
  if ([string]$existing.mode -eq "desktop") {
    Write-Host ("Axiom 桌面窗口已在运行：" + $existing.url + "  （请在任务栏切换窗口）")
    exit 0
  }
  Write-Host "检测到旧版浏览器模式服务仍在运行。请先运行 stop.cmd，再运行 start.cmd 切换到独立桌面窗口。"
  exit 1
}
if ($existing -and $existing.pid) {
  $oldProc = Get-Process -Id ([int]$existing.pid) -ErrorAction SilentlyContinue
  if ($oldProc) {
    Write-Host ("发现 Axiom 运行记录（PID " + $existing.pid + "）但健康检查失败。请先运行 stop.cmd，再重试。")
    exit 1
  }
}
if (Test-Path -LiteralPath $runtimeFile) { Remove-Item -LiteralPath $runtimeFile -Force -ErrorAction SilentlyContinue }

$logDir = Join-Path $Root "logs"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$stdout = Join-Path $logDir "desktop.out.log"
$stderr = Join-Path $logDir "desktop.err.log"

Write-Host "正在启动 Axiom 桌面窗口…"
$hadRunAsNode = Test-Path Env:ELECTRON_RUN_AS_NODE
$oldRunAsNode = $env:ELECTRON_RUN_AS_NODE
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
try {
  $quotedMain = '"' + $main + '"'
  $proc = Start-Process -FilePath $electron -ArgumentList $quotedMain -WorkingDirectory $Root -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
} catch {
  Write-Host ("无法启动 Electron 桌面进程：" + $_.Exception.Message)
  exit 1
} finally {
  if ($hadRunAsNode) { $env:ELECTRON_RUN_AS_NODE = $oldRunAsNode } else { Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue }
}

$deadline = (Get-Date).AddSeconds(30)
$url = $null
$health = $null
do {
  Start-Sleep -Milliseconds 350
  try { $proc.Refresh() } catch { }
  if (Test-Path -LiteralPath $runtimeFile) {
    try {
      $rt = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json
      if ([int]$rt.pid -eq $proc.Id -and $rt.url -and ([string]$rt.mode -eq "desktop")) {
        $health = Get-AeroHealth ([string]$rt.url)
        if ($health) { $url = [string]$rt.url; break }
      }
    } catch { }
  }
  try { if ($proc.HasExited) { break } } catch { }
} while ((Get-Date) -lt $deadline)

if (-not $url) {
  Write-Host "Axiom 启动失败。请检查："
  Write-Host ("  标准输出：" + $stdout)
  Write-Host ("  标准错误：" + $stderr)
  if (Test-Path -LiteralPath $stderr) {
    try { $tail = (Get-Content -LiteralPath $stderr -Tail 15 -ErrorAction Stop) -join [Environment]::NewLine; if ($tail) { Write-Host $tail } } catch { }
  }
  try { $proc.Refresh(); if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } } catch { }
  exit 1
}

Write-Host ("Axiom 桌面窗口已启动：" + $url + "  （仅本机 127.0.0.1）")
Write-Host "关闭窗口即退出；也可以双击本目录的 stop.cmd。"
Write-Host "数据目录：$Root\data；日志：$logDir"
exit 0

