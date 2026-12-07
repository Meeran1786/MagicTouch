# MagicTouch wall on Windows: names and places shared by install.ps1, start-wall.ps1, stop-wall.ps1
# and uninstall.ps1. Windows PowerShell 5.1 (built into Windows 10 and 11). ASCII only: Windows
# PowerShell reads a script without a byte-order mark in the PC's own code page.

$MT = @{
  Name        = 'MagicTouch'
  Publisher   = 'Maqsusi EduTech'
  # the program (replaced on every upgrade)
  InstallDir  = Join-Path $env:ProgramFiles 'MagicTouch'
  # the school's own things (kept on every upgrade and, unless asked, on uninstall)
  HomeDir     = Join-Path $env:ProgramData 'MagicTouch'
  UninstallKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\MagicTouchWall'
  FirewallRule = 'MagicTouch Wall'
  ShortcutDir = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\MagicTouch'
  StartupLink = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\StartUp\MagicTouch Wall.lnk'
  DesktopDir  = Join-Path $env:PUBLIC 'Desktop'
}
$MT.AppDir      = Join-Path $MT.InstallDir 'app'
$MT.NodeExe     = Join-Path $MT.InstallDir 'node\node.exe'
$MT.DataDir     = Join-Path $MT.HomeDir 'data'
$MT.LogDir      = Join-Path $MT.HomeDir 'logs'
$MT.Settings    = Join-Path $MT.HomeDir 'settings.json'
$MT.ScriptDir   = Join-Path $MT.AppDir 'install\windows'
# the wall's browser profile: its own, so the camera permission and full-screen setting stay put
$MT.BrowserProfile = Join-Path $env:LOCALAPPDATA 'MagicTouch\wall-browser'

function Get-MtSettings {
  $s = [ordered]@{ port = 8090; httpsPort = 8443; browser = 'auto'; kiosk = $true; node = '' }
  if (Test-Path $MT.Settings) {
    try {
      $saved = Get-Content -Raw -Path $MT.Settings | ConvertFrom-Json
      foreach ($p in $saved.PSObject.Properties) { $s[$p.Name] = $p.Value }
    } catch {
      Write-Warning "Could not read $($MT.Settings): $($_.Exception.Message). Using the usual settings."
    }
  }
  return $s
}

# node.exe: the one installed with MagicTouch, else the one named in settings.json, else the PC's own
function Get-MtNode($settings) {
  if (Test-Path $MT.NodeExe) { return $MT.NodeExe }
  if ($settings.node -and (Test-Path $settings.node)) { return $settings.node }
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

function Test-MtHealth($port) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$port/api/health"
    return ($r.StatusCode -eq 200 -and $r.Content -match '"ok":true')
  } catch {
    return $false
  }
}

# Chrome first, then Edge (always on Windows 10 and 11)
function Find-MtBrowser($want) {
  $chrome = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  $edge = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
  )
  $order = if ($want -eq 'edge') { $edge + $chrome } else { $chrome + $edge }
  foreach ($p in $order) { if ($p -and (Test-Path $p)) { return $p } }
  return $null
}

# the node processes that run this wall's server (found by their command line)
function Get-MtServerProcesses {
  $script = (Join-Path $MT.AppDir 'server\index.js')
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($script.ToLower()) }
}
