<#
  在本机创建 Axiom 独立桌面窗口的桌面与开始菜单快捷方式；不需要管理员权限。
  不改注册表、不创建系统服务、不碰 DSH 的任何配置。
  用法：powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 [-NoStart]
#>
[CmdletBinding()]
param(
  [switch]$NoStart
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
# Prefer the Node runtime shipped inside the portable package.
$bundledNodeDir = Join-Path $Root ".runtime\node"
if (Test-Path -LiteralPath (Join-Path $bundledNodeDir "node.exe")) {
  $env:Path = $bundledNodeDir + ";" + $env:Path
}
$startScript = Join-Path $Root "start.ps1"
$entry = Join-Path $Root "main.mjs"
$electron = Join-Path $Root "node_modules\electron\dist\electron.exe"
if (-not (Test-Path -LiteralPath $entry) -or -not (Test-Path -LiteralPath $electron) -or -not (Test-Path -LiteralPath $startScript)) {
  Write-Host "安装文件不完整：缺少 Electron 运行时或 main.mjs。请在 aeropilot 目录执行 npm install 后重试。"
  exit 1
}
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Write-Host "没有找到 Node.js 22+。请安装 Node.js，或使用包含 .runtime\node 的完整分发包。"; exit 1 }
$verText = [string](& $node.Source -p "process.versions.node" 2>$null)
$major = 0; try { $major = [int]($verText.Trim().Split(".")[0]) } catch { }
if ($major -lt 22) { Write-Host ("需要 Node.js 22+，当前为 " + $verText.Trim()); exit 1 }

$lnkName = "Axiom Aerospace Special Edition.lnk"
$desktop = [Environment]::GetFolderPath("Desktop")
$programs = [Environment]::GetFolderPath("Programs")
$powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$icon = Join-Path $Root "assets\aeropilot.ico"
$shell = New-Object -ComObject WScript.Shell
$made = @()
foreach ($dir in @($desktop, $programs)) {
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $linkPath = Join-Path $dir $lnkName
  $sc = $shell.CreateShortcut($linkPath)
  $sc.TargetPath = $powershell
  $sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$startScript"""
  $sc.WorkingDirectory = $Root
  if (Test-Path -LiteralPath $icon) { $sc.IconLocation = $icon + ",0" }
  $sc.Description = "Axiom · Aerospace Special Edition — 航空航天特化本地 AI 桌面平台（独立窗口）"
  $sc.WindowStyle = 7
  $sc.Save()
  $made += $linkPath
}
Write-Host "已创建快捷方式："
foreach ($p in $made) { Write-Host ("  " + $p) }
Write-Host "安装目录：$Root"
Write-Host "只创建了快捷方式，没有修改 DSH、系统注册表或开机启动项。Electron 与新增运行依赖都在本目录。"
if (-not $NoStart) { & $startScript }
exit 0
