# Removes the MagicTouch wall from this PC. The school's data (logins, class lists, licence, logo) in
# C:\ProgramData\MagicTouch stays, so a reinstall picks up where the school left off.
#   uninstall.ps1 -RemoveData   also deletes the school's data (asks first unless -Yes)
param([switch]$RemoveData, [switch]$Yes)
$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'common.ps1')

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $self = $MyInvocation.MyCommand.Path
  $more = ''
  if ($RemoveData) { $more += ' -RemoveData' }
  if ($Yes) { $more += ' -Yes' }
  Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$self`"$more"
  exit 0
}
if (-not $Yes) {
  $answer = Read-Host 'Remove MagicTouch from this PC? The school data stays. Type Y and press Enter'
  if ($answer -notmatch '^[yY]') { exit 0 }
}
& (Join-Path $PSScriptRoot 'stop-wall.ps1')
Start-Sleep -Seconds 1
Remove-Item -Force -ErrorAction SilentlyContinue $MT.StartupLink, (Join-Path $MT.DesktopDir 'MagicTouch Wall.lnk')
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $MT.ShortcutDir
Get-NetFirewallRule -DisplayName $MT.FirewallRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $MT.UninstallKey
Set-Location $env:TEMP
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $MT.InstallDir
if ($RemoveData) {
  $sure = $Yes
  if (-not $sure) {
    $answer = Read-Host "Also DELETE the school's logins, class lists and licence in $($MT.HomeDir)? This cannot be undone. Type DELETE"
    $sure = ($answer -ceq 'DELETE')
  }
  if ($sure) { Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $MT.HomeDir }
}
Write-Host ''
Write-Host '  MagicTouch has been removed.' -ForegroundColor Green
if (Test-Path $MT.HomeDir) { Write-Host "  The school's data is still in $($MT.HomeDir)." }
if (-not $Yes) { Read-Host 'Press Enter to close' | Out-Null }
