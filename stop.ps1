<#
  停止通过 start.ps1 启动的 Axiom（Electron 独立窗口）或旧版 Node 服务。
  会核对 PID 的命令行确实是本目录 main.mjs 的 electron 进程或 server\index.mjs 的 node 进程，避免误结束其它程序。
  只清理本项目 data\runtime.json，不删除会话、设置和加密密钥库。
#>
[CmdletBinding()]
param(
  [switch]$Quiet
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$runtimeFile = Join-Path $Root "data\runtime.json"
if (-not (Test-Path -LiteralPath $runtimeFile)) {
  if (-not $Quiet) { Write-Host "Axiom 当前未运行。" }
  exit 0
}
$rt = $null
try { $rt = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json } catch { }
if (-not $rt -or -not $rt.pid) {
  Write-Host "runtime.json 无法读取，未结束任何进程。请检查后重试。"
  exit 1
}
$pidValue = 0
try { $pidValue = [int]$rt.pid } catch { }
if ($pidValue -le 0) { Write-Host "runtime.json 中的 PID 无效。"; exit 1 }
$proc = Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId=" + $pidValue) -ErrorAction SilentlyContinue
if (-not $proc) {
  try { Remove-Item -LiteralPath $runtimeFile -Force -ErrorAction SilentlyContinue } catch { }
  if (-not $Quiet) { Write-Host "服务进程已不存在，已清理残留的运行记录。" }
  exit 0
}
$cmdLine = [string]$proc.CommandLine
$actualCmd = $cmdLine.Replace("\", "/").ToLowerInvariant()
$expectedMain = (Join-Path $Root "main.mjs").Replace("\", "/").ToLowerInvariant()
$expectedServer = (Join-Path $Root "server\index.mjs").Replace("\", "/").ToLowerInvariant()
$isDesktop = (($proc.Name -ieq "electron.exe") -and $actualCmd.Contains($expectedMain))
$isLegacy = (($proc.Name -ieq "node.exe") -and $actualCmd.Contains($expectedServer))
if (-not ($isDesktop -or $isLegacy)) {
  Write-Host ("拒绝结束 PID " + $pidValue + "：它不是本目录 Axiom 的 Electron 窗口或 Node 服务。")
  exit 1
}
try { Stop-Process -Id $pidValue -Force -ErrorAction Stop } catch {
  Write-Host ("无法停止进程：" + $_.Exception.Message)
  exit 1
}
$deadline = (Get-Date).AddSeconds(8)
do {
  Start-Sleep -Milliseconds 200
  $alive = Get-Process -Id $pidValue -ErrorAction SilentlyContinue
} while ($alive -and (Get-Date) -lt $deadline)
if ($alive) { Write-Host ("PID " + $pidValue + " 尚未退出，请稍后重试。"); exit 1 }
$cur = $null
try { $cur = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json } catch { }
if ($cur -and [int]$cur.pid -eq $pidValue) {
  try { Remove-Item -LiteralPath $runtimeFile -Force -ErrorAction SilentlyContinue } catch { }
}
if (-not $Quiet) { Write-Host "Axiom 已停止。数据与密钥库保留在 data 目录。" }
exit 0

