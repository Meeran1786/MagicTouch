# Installs (or upgrades) the MagicTouch wall on a Windows 10 or 11 PC. Run it with
# "Install MagicTouch.cmd" from the MagicTouch USB stick: it asks Windows for permission, then
#   1. copies the wall to C:\Program Files\MagicTouch (the program, replaced on every upgrade)
#   2. keeps the school's logins, class lists, licence and logo in C:\ProgramData\MagicTouch\data
#      (never touched by an upgrade)
#   3. puts the school's licence.json in place, when it is next to the installer
#   4. adds desktop and Start menu icons, starts the wall when Windows starts, lets phones on the
#      school Wi-Fi reach it (Windows firewall), keeps the screen on while the wall is in use
#   5. opens the Wall check page
# Options: -NoAutoStart  -KeepPowerSettings  -AllowPublicNetwork  -Port 8090  -NoStart  -Quiet
param(
  [string]$Package = '',
  [int]$Port = 0,
  [switch]$NoAutoStart,
  [switch]$KeepPowerSettings,
  [switch]$AllowPublicNetwork,
  [switch]$NoStart,
  [switch]$Quiet
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

function Say($text) { Write-Host "  $text" }
function Step($text) { Write-Host ''; Write-Host "> $text" -ForegroundColor Magenta }
function Fail($text) {
  Write-Host ''
  Write-Host "  MagicTouch was not installed: $text" -ForegroundColor Red
  exit 1
}

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Fail 'Windows did not give permission. Right-click "Install MagicTouch" and choose "Run as administrator".'
}
if (-not $Package) { $Package = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path }
$srcApp = Join-Path $Package 'app'
if (-not (Test-Path (Join-Path $srcApp 'server\index.js'))) { Fail "the 'app' folder is missing next to the installer ($Package)." }
if (-not [Environment]::Is64BitOperatingSystem) { Fail 'MagicTouch needs 64-bit Windows 10 or 11.' }

New-Item -ItemType Directory -Force -Path $MT.LogDir | Out-Null
Start-Transcript -Path (Join-Path $MT.LogDir 'install.log') -Append | Out-Null
$version = (Get-Content -Raw (Join-Path $srcApp 'package.json') | ConvertFrom-Json).version
Write-Host ''
Write-Host "  MagicTouch wall $version" -ForegroundColor Magenta
Write-Host '  ------------------------'

# ---- 1. Node.js -------------------------------------------------------------
Step 'Checking Node.js (the engine the wall runs on)'
$srcNode = Join-Path $Package 'node\node.exe'
$nodeFromPc = $null
if (-not (Test-Path $srcNode)) {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) {
    $major = [int]((& $cmd.Source --version) -replace '^v(\d+).*$', '$1')
    if ($major -ge 18) { $nodeFromPc = $cmd.Source }
  }
  if (-not $nodeFromPc) { Fail 'Node.js is not on this USB stick and not on this PC. Ask MagicTouch for the full installer.' }
  Say "Using this PC's Node.js: $nodeFromPc"
} else {
  Say 'Using the Node.js that comes with MagicTouch.'
}

# ---- 2. Stop a running wall (upgrade) ---------------------------------------
Step 'Stopping the wall if it is running'
& (Join-Path $PSScriptRoot 'stop-wall.ps1')
Start-Sleep -Seconds 1

# ---- 3. Copy the program ----------------------------------------------------
Step "Copying MagicTouch to $($MT.InstallDir) (a few minutes)"
New-Item -ItemType Directory -Force -Path $MT.InstallDir | Out-Null
# /MIR makes the folder match the new version exactly (node_modules included); an old data folder
# from a hand-run copy is left alone and moved below
robocopy $srcApp $MT.AppDir /MIR /XD data /XF .env /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
if ($LASTEXITCODE -ge 8) { Fail "copying the files failed (robocopy code $LASTEXITCODE). Is the USB stick still in?" }
if (Test-Path $srcNode) {
  New-Item -ItemType Directory -Force -Path (Split-Path $MT.NodeExe) | Out-Null
  Copy-Item -Force $srcNode $MT.NodeExe
  $lic = Join-Path $Package 'node\LICENSE'
  if (Test-Path $lic) { Copy-Item -Force $lic (Join-Path (Split-Path $MT.NodeExe) 'LICENSE') }
}
Get-ChildItem -Recurse -File -Path $MT.InstallDir -Include *.ps1, *.cmd | Unblock-File -ErrorAction SilentlyContinue
Say 'Copied.'

# ---- 4. The school's data folder ---------------------------------------------
Step "Setting up the school's data folder: $($MT.DataDir)"
New-Item -ItemType Directory -Force -Path $MT.DataDir | Out-Null
$oldData = Join-Path $MT.AppDir 'data'
if ((Test-Path (Join-Path $oldData 'store.json')) -and -not (Test-Path (Join-Path $MT.DataDir 'store.json'))) {
  Copy-Item -Recurse -Force (Join-Path $oldData '*') $MT.DataDir
  Say 'Moved the logins from the old copy into the data folder.'
}
# the AI question writer's key (a paid add-on) lives in data\.env, so upgrades keep it
$keyFile = Join-Path $MT.DataDir '.env'
foreach ($old in @((Join-Path $Package 'ai-writer.env'), (Join-Path $oldData '..\.env'))) {
  if ((Test-Path $old) -and -not (Test-Path $keyFile)) {
    Copy-Item -Force $old $keyFile
    Say 'Added the AI question writer key.'
  }
}
# every Windows user of this PC may run the wall, so every user may write its data (Users = S-1-5-32-545)
icacls $MT.HomeDir /grant '*S-1-5-32-545:(OI)(CI)M' /T /Q | Out-Null
Say 'Ready. Upgrades never touch this folder.'

# ---- 5. Licence ---------------------------------------------------------------
Step 'School licence'
$srcLic = Join-Path $Package 'licence.json'
$dstLic = Join-Path $MT.DataDir 'licence.json'
if (Test-Path $srcLic) {
  try {
    $l = Get-Content -Raw $srcLic | ConvertFrom-Json
    if (-not $l.school -or -not $l.levels) { throw 'it has no school name or classes' }
  } catch {
    Fail "licence.json is not a MagicTouch licence ($($_.Exception.Message)). Ask MagicTouch for the school's file."
  }
  if (Test-Path $dstLic) { Copy-Item -Force $dstLic (Join-Path $MT.DataDir 'licence.previous.json') }
  Copy-Item -Force $srcLic $dstLic
  Say "Licence for $($l.school), valid until $($l.validUntil)."
} elseif (Test-Path $dstLic) {
  Say 'Keeping the licence already on this PC.'
} else {
  Say 'No licence.json next to the installer: the wall runs as a demo with every class. Add it later (see the guide).' 
}

# ---- 6. Settings ----------------------------------------------------------------
$settings = Get-MtSettings
if ($Port -gt 0) { $settings.port = $Port }
if ($nodeFromPc) { $settings.node = $nodeFromPc } else { $settings.node = '' }
($settings | ConvertTo-Json) | Set-Content -Encoding ASCII -Path $MT.Settings

# ---- 7. Icons and start with Windows ---------------------------------------------
Step 'Adding icons'
$shell = New-Object -ComObject WScript.Shell
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$icon = Join-Path $MT.ScriptDir 'magictouch.ico'
function New-MtLink($path, $script, $arguments, $description) {
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = $ps
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $MT.ScriptDir $script)`" $arguments"
  $lnk.WorkingDirectory = $MT.AppDir
  $lnk.WindowStyle = 7
  $lnk.Description = $description
  if (Test-Path $icon) { $lnk.IconLocation = $icon }
  $lnk.Save()
}
New-Item -ItemType Directory -Force -Path $MT.ShortcutDir | Out-Null
New-MtLink (Join-Path $MT.DesktopDir 'MagicTouch Wall.lnk') 'start-wall.ps1' '' 'Open the MagicTouch wall'
New-MtLink (Join-Path $MT.ShortcutDir 'MagicTouch Wall.lnk') 'start-wall.ps1' '' 'Open the MagicTouch wall'
New-MtLink (Join-Path $MT.ShortcutDir 'Wall check.lnk') 'start-wall.ps1' '-Page setup-check' 'Check the projector, sound, pen and licence'
New-MtLink (Join-Path $MT.ShortcutDir 'School view.lnk') 'start-wall.ps1' '-Page school' 'Usage, logins, classes and settings'
New-MtLink (Join-Path $MT.ShortcutDir 'First-day guide.lnk') 'start-wall.ps1' '-Page guide' 'How to set up the wall'
New-MtLink (Join-Path $MT.ShortcutDir 'Stop MagicTouch.lnk') 'stop-wall.ps1' '' 'Close the wall and stop its server'
New-MtLink (Join-Path $MT.ShortcutDir 'Uninstall MagicTouch.lnk') 'uninstall.ps1' '' 'Remove MagicTouch from this PC'
if ($NoAutoStart) {
  Remove-Item -Force -ErrorAction SilentlyContinue $MT.StartupLink
  Say 'Icons added. The wall will NOT start by itself (use the desktop icon).'
} else {
  New-MtLink $MT.StartupLink 'start-wall.ps1' '' 'Start the MagicTouch wall when Windows starts'
  Say 'Icons added. The wall opens by itself when anyone signs in to Windows.'
}

# ---- 8. Firewall (phone remote) -------------------------------------------------
Step 'Letting phones on the school Wi-Fi reach the wall'
Get-NetFirewallRule -DisplayName $MT.FirewallRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
$profiles = if ($AllowPublicNetwork) { @('Domain', 'Private', 'Public') } else { @('Domain', 'Private') }
New-NetFirewallRule -DisplayName $MT.FirewallRule -Description 'MagicTouch wall: phone remote and MagicBook' `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort @("$($settings.port)", "$($settings.httpsPort)") `
  -Profile $profiles | Out-Null
$public = Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' }
if ($public -and -not $AllowPublicNetwork) {
  Say "Note: this PC's network '$($public[0].Name)' is set to Public, so phones cannot reach the wall yet."
  Say 'In Windows Settings > Network, set the school Wi-Fi to Private (see the guide).'
} else {
  Say 'Done.'
}

# ---- 9. Keep the screen on --------------------------------------------------------
if (-not $KeepPowerSettings) {
  Step 'Keeping the projector picture on (no sleep while plugged in)'
  powercfg /change monitor-timeout-ac 0 | Out-Null
  powercfg /change standby-timeout-ac 0 | Out-Null
  Say 'Done. (Run the installer with -KeepPowerSettings to skip this.)'
}

# ---- 10. Programs and Features entry --------------------------------------------
$uninstall = "`"$ps`" -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $MT.ScriptDir 'uninstall.ps1')`""
New-Item -Force -Path $MT.UninstallKey | Out-Null
$size = [int]((Get-ChildItem -Recurse -File $MT.InstallDir | Measure-Object -Sum Length).Sum / 1KB)
$entry = @{
  DisplayName = 'MagicTouch Wall'; DisplayVersion = $version; Publisher = $MT.Publisher
  InstallLocation = $MT.InstallDir; UninstallString = $uninstall; DisplayIcon = $icon
}
foreach ($k in $entry.Keys) { Set-ItemProperty -Path $MT.UninstallKey -Name $k -Value $entry[$k] }
Set-ItemProperty -Path $MT.UninstallKey -Name EstimatedSize -Value $size -Type DWord
Set-ItemProperty -Path $MT.UninstallKey -Name NoModify -Value 1 -Type DWord
Set-ItemProperty -Path $MT.UninstallKey -Name NoRepair -Value 1 -Type DWord

Write-Host ''
Write-Host "  MagicTouch wall $version is installed." -ForegroundColor Green
Write-Host "  Program:     $($MT.InstallDir)"
Write-Host "  School data: $($MT.DataDir)   (back this folder up)"
Write-Host ''
Stop-Transcript | Out-Null

if (-not $NoStart) {
  # open the Wall check as the signed-in user, not as administrator (explorer starts the icon normally)
  Start-Process explorer.exe -ArgumentList ('"' + (Join-Path $MT.ShortcutDir 'Wall check.lnk') + '"')
}
if (-not $Quiet) { Write-Host '  The Wall check page opens next. Go down its list.' }
exit 0
