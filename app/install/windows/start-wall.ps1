# Starts the MagicTouch wall: the server (hidden, if it is not running yet), then the browser.
#   start-wall.ps1                     the wall, full screen (the desktop icon and Windows start-up)
#   start-wall.ps1 -Page setup-check   the Wall check page in a normal window
#   start-wall.ps1 -Page school        the School view in a normal window
#   start-wall.ps1 -ServerOnly         only the server (for a PC that shows the wall some other way)
param(
  [string]$Page = '',
  [switch]$ServerOnly
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$settings = Get-MtSettings
$port = [int]$settings.port
New-Item -ItemType Directory -Force -Path $MT.DataDir, $MT.LogDir | Out-Null

function Show-Problem($text) {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show($text, 'MagicTouch', 'OK', 'Warning')
}

if (-not (Test-MtHealth $port)) {
  $node = Get-MtNode $settings
  if (-not $node) {
    Show-Problem "MagicTouch cannot find Node.js. Run 'Install MagicTouch' again from the MagicTouch USB stick."
    exit 1
  }
  $log = Join-Path $MT.LogDir 'server.log'
  $errLog = Join-Path $MT.LogDir 'server-errors.log'
  foreach ($f in @($log, $errLog)) {
    if (Test-Path $f) { Move-Item -Force $f ($f -replace '\.log$', '.previous.log') }
  }
  $env:PORT = "$port"
  $env:HTTPS_PORT = "$($settings.httpsPort)"
  $env:MT_DATA_DIR = $MT.DataDir
  Start-Process -FilePath $node -ArgumentList ('"' + (Join-Path $MT.AppDir 'server\index.js') + '"') `
    -WorkingDirectory $MT.AppDir -WindowStyle Hidden `
    -RedirectStandardOutput $log -RedirectStandardError $errLog | Out-Null
  $up = $false
  for ($i = 0; $i -lt 60 -and -not $up; $i++) {
    Start-Sleep -Milliseconds 500
    $up = Test-MtHealth $port
  }
  if (-not $up) {
    Show-Problem "The MagicTouch wall did not start. Restart the PC and try again. If it still does not start, send the files in $($MT.LogDir) to MagicTouch support."
    exit 1
  }
}
if ($ServerOnly) { exit 0 }

$browser = Find-MtBrowser $settings.browser
$url = "http://localhost:$port/wall/"
if ($Page -eq 'setup-check') { $url += 'setup-check/' }
elseif ($Page -eq 'school') { $url += 'school/' }
elseif ($Page -eq 'guide') { $url += 'setup-guide/' }
if (-not $browser) {
  Start-Process $url
  exit 0
}
New-Item -ItemType Directory -Force -Path $MT.BrowserProfile | Out-Null
$browserArgs = @(
  "--user-data-dir=`"$($MT.BrowserProfile)`"",
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-session-crashed-bubble',
  '--disable-features=Translate',
  '--autoplay-policy=no-user-gesture-required',
  '--overscroll-history-navigation=0'
)
if ($Page) {
  $browserArgs += '--new-window'
} elseif ($settings.kiosk) {
  # full screen with no address bar; Alt+F4 closes it
  $browserArgs += '--kiosk'
  if ($browser -like '*msedge.exe') { $browserArgs += '--edge-kiosk-type=fullscreen' }
} else {
  $browserArgs += '--start-fullscreen'
}
$browserArgs += $url
Start-Process -FilePath $browser -ArgumentList $browserArgs | Out-Null
