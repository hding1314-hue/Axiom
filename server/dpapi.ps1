param([Parameter(Mandatory=$true)][ValidateSet('protect','unprotect')][string]$Action)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
  Add-Type -AssemblyName System.Security
} catch {
  Add-Type -AssemblyName System.Security.Cryptography.ProtectedData -ErrorAction Stop
}
$raw = [Console]::In.ReadToEnd().Trim()
$bytes = [Convert]::FromBase64String($raw)
$entropy = [Text.Encoding]::UTF8.GetBytes('AeroPilot.Vault.v1')  # historical literal: keep unchanged so saved DPAPI ciphertexts still decrypt
if ($Action -eq 'protect') {
  $out = [Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
} else {
  $out = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
}
[Console]::Out.Write([Convert]::ToBase64String($out))
