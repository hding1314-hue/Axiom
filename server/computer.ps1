# Axiom computer helper: screenshot / mouse / keyboard (local only, ASCII-only for PS 5.1).
param(
  [Parameter(Mandatory = $true)][string]$Action,   # screenshot | mouse | keys
  [string]$Path = '',
  [int]$X = 0,
  [int]$Y = 0,
  [int]$W = 0,
  [int]$H = 0,
  [int]$ToX = 0,
  [int]$ToY = 0,
  [string]$Button = 'click',
  [int]$Delta = 0,
  [string]$Key = ''
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}

try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class AeroInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@

  if ($Action -eq 'screenshot') {
    try { [AeroInput]::SetProcessDPIAware() | Out-Null } catch {}
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $sx = $vs.X; $sy = $vs.Y; $sw = $vs.Width; $sh = $vs.Height
    if ($W -gt 0 -and $H -gt 0) { $sx = $X; $sy = $Y; $sw = $W; $sh = $H }
    $bmp = New-Object System.Drawing.Bitmap -ArgumentList $sw, $sh
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($sx, $sy, 0, 0, (New-Object System.Drawing.Size -ArgumentList $sw, $sh))
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
    Write-Output ("screenshot {0}x{1} at {2},{3}" -f $sw, $sh, $sx, $sy)
    exit 0
  }

  if ($Action -eq 'mouse') {
    $LDOWN = 0x0002; $LUP = 0x0004; $RDOWN = 0x0008; $RUP = 0x0010; $WHEEL = 0x0800
    switch ($Button) {
      'move' { [AeroInput]::SetCursorPos($X, $Y) | Out-Null }
      'click' {
        [AeroInput]::SetCursorPos($X, $Y) | Out-Null; Start-Sleep -Milliseconds 60
        [AeroInput]::mouse_event($LDOWN, 0, 0, 0, [UIntPtr]::Zero)
        [AeroInput]::mouse_event($LUP, 0, 0, 0, [UIntPtr]::Zero)
      }
      'double_click' {
        [AeroInput]::SetCursorPos($X, $Y) | Out-Null; Start-Sleep -Milliseconds 60
        for ($i = 0; $i -lt 2; $i++) {
          [AeroInput]::mouse_event($LDOWN, 0, 0, 0, [UIntPtr]::Zero)
          [AeroInput]::mouse_event($LUP, 0, 0, 0, [UIntPtr]::Zero)
          Start-Sleep -Milliseconds 90
        }
      }
      'right_click' {
        [AeroInput]::SetCursorPos($X, $Y) | Out-Null; Start-Sleep -Milliseconds 60
        [AeroInput]::mouse_event($RDOWN, 0, 0, 0, [UIntPtr]::Zero)
        [AeroInput]::mouse_event($RUP, 0, 0, 0, [UIntPtr]::Zero)
      }
      'drag' {
        [AeroInput]::SetCursorPos($X, $Y) | Out-Null; Start-Sleep -Milliseconds 80
        [AeroInput]::mouse_event($LDOWN, 0, 0, 0, [UIntPtr]::Zero)
        $steps = 14
        for ($i = 1; $i -le $steps; $i++) {
          $mx = [int]($X + ($ToX - $X) * $i / $steps)
          $my = [int]($Y + ($ToY - $Y) * $i / $steps)
          [AeroInput]::SetCursorPos($mx, $my) | Out-Null
          Start-Sleep -Milliseconds 18
        }
        [AeroInput]::mouse_event($LUP, 0, 0, 0, [UIntPtr]::Zero)
      }
      'scroll' { [AeroInput]::mouse_event($WHEEL, 0, 0, $Delta, [UIntPtr]::Zero) }
      default { throw "unknown mouse action: $Button" }
    }
    Write-Output "mouse $Button ok"
    exit 0
  }

  if ($Action -eq 'keys') {
    Add-Type -AssemblyName System.Windows.Forms
    if ($Key) { [System.Windows.Forms.SendKeys]::SendWait($Key); Write-Output 'keys sent' }
    $b64 = $env:AEROPILOT_TYPE_B64
    if ($b64) {
      $text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b64))
      $old = $null
      try { $old = Get-Clipboard -Raw -ErrorAction Stop } catch { $old = $null }
      Set-Clipboard -Value $text
      Start-Sleep -Milliseconds 80
      [System.Windows.Forms.SendKeys]::SendWait('^v')
      Start-Sleep -Milliseconds 220
      if ($old) { try { Set-Clipboard -Value $old } catch {} }
      Write-Output ("typed {0} chars" -f $text.Length)
    }
    exit 0
  }

  throw "unknown Action: $Action"
}
catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
