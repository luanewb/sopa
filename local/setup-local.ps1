param(
  [switch]$Unattended
)

$ErrorActionPreference = 'Stop'
$Port = 5180
$ProjectDir = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $PSScriptRoot 'logs'
$StopFlagFile = Join-Path $LogDir 'stop.flag'
$RunHiddenVbs = Join-Path $PSScriptRoot 'run-hidden.vbs'
$StartupDir = [Environment]::GetFolderPath('Startup')
$StartupShortcut = Join-Path $StartupDir 'SOPA-POS-Local.lnk'
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$DesktopShortcut = Join-Path $DesktopDir 'SOPA POS.url'

function Test-PortListening([int]$port) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $port, $null, $null)
    $connected = $iar.AsyncWaitHandle.WaitOne(400, $false)
    if ($connected -and $client.Connected) {
      $client.EndConnect($iar)
      $client.Close()
      return $true
    }
    $client.Close()
    return $false
  } catch {
    return $false
  }
}

function Get-LanIp {
  try {
    $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike '127.*' -and
        $_.IPAddress -notlike '169.254.*' -and
        $_.InterfaceAlias -notlike '*Loopback*' -and
        $_.InterfaceAlias -notlike '*vEthernet*'
      } |
      Select-Object -ExpandProperty IPAddress
    if ($ips) {
      return ($ips | Select-Object -First 1)
    }
  } catch {}
  try {
    $match = ipconfig | Select-String -Pattern 'IPv4 Address[.\s]*:\s*([0-9.]+)' |
      ForEach-Object { $_.Matches[0].Groups[1].Value } |
      Where-Object { $_ -notlike '127.*' -and $_ -notlike '169.254.*' } |
      Select-Object -First 1
    if ($match) { return $match }
  } catch {}
  return $null
}

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host '   SOPA POS - CAI DAT & TU KHOI DONG LOCAL (PORT 5180)' -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan
Write-Host ''

# 1. Check Node.js & npm
Write-Host '[1/6] Kiem tra Node.js...' -ForegroundColor Yellow
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $nodeCmd -or -not $npmCmd) {
  Write-Host 'LOI: May tinh chua cai Node.js!' -ForegroundColor Red
  Write-Host 'Vui long tai ban LTS tai: https://nodejs.org roi chay lai file nay.' -ForegroundColor White
  exit 1
}
$nodeVer = & node -v
$npmVer = & npm.cmd -v
Write-Host "      Node $nodeVer | npm $npmVer - OK" -ForegroundColor Green

Set-Location $ProjectDir
$env:WRANGLER_HIDE_BANNER = 'true'

# 2. Install dependencies if missing
if (-not (Test-Path (Join-Path $ProjectDir 'node_modules'))) {
  Write-Host '[2/6] Dang cai dat thu vien (npm install)...' -ForegroundColor Yellow
  & npm.cmd install
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'LOI: npm install that bai.' -ForegroundColor Red
    exit 1
  }
} else {
  Write-Host '[2/6] Thu vien node_modules da san sang - Bo qua.' -ForegroundColor Green
}

# 3. Apply local D1 migrations (safe, keeps existing data)
Write-Host '[3/6] Cap nhat cau truc Database Local...' -ForegroundColor Yellow
& npm.cmd run db:migrate:local
if ($LASTEXITCODE -ne 0) {
  Write-Host 'LOI: Khong the cap nhat database local.' -ForegroundColor Red
  exit 1
}

# 4. Build production bundle
Write-Host '[4/6] Dang build ban chay toi uu (npm run build)...' -ForegroundColor Yellow
& npm.cmd run build
if ($LASTEXITCODE -ne 0) {
  Write-Host 'LOI: Build that bai.' -ForegroundColor Red
  exit 1
}

# 5. Register Windows Startup shortcut & Desktop shortcut
Write-Host '[5/6] Dang ky tu khoi dong cung Windows & tao shortcut Desktop...' -ForegroundColor Yellow
$wsh = New-Object -ComObject WScript.Shell
$shortcut = $wsh.CreateShortcut($StartupShortcut)
$shortcut.TargetPath = 'wscript.exe'
$shortcut.Arguments = "//B //Nologo `"$RunHiddenVbs`""
$shortcut.WorkingDirectory = $ProjectDir
$shortcut.Description = 'Tu khoi dong SOPA POS Local (port 5180)'
$shortcut.Save()

$urlContent = "[InternetShortcut]`r`nURL=http://localhost:$Port`r`n"
[System.IO.File]::WriteAllText($DesktopShortcut, $urlContent, [System.Text.Encoding]::ASCII)

# Configure Windows Firewall if running as Administrator
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
  try {
    Remove-NetFirewallRule -DisplayName 'SOPA POS Local (5180)' -ErrorAction SilentlyContinue
    New-NetFirewallRule -DisplayName 'SOPA POS Local (5180)' `
      -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port `
      -Profile Private,Domain | Out-Null
    Write-Host '      Da mo cong LAN 5180 tren Windows Firewall.' -ForegroundColor Green
  } catch {
    Write-Host '      Canh bao: Khong the tao quy tac Firewall tu dong.' -ForegroundColor DarkYellow
  }
} else {
  Write-Host '      Luu y: Neu dien thoai cung Wi-Fi khong vao duoc, chay file local\mo-cong-lan-5180.bat' -ForegroundColor DarkYellow
}

# 6. Stop any old server on port 5180, start fresh background server & wait for health check
Write-Host '[6/6] Dang khoi dong lai server ngam tren port 5180...' -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$WatchdogPidFile = Join-Path $LogDir 'watchdog.pid'
$ServerPidFile = Join-Path $LogDir 'server.pid'

if ((Test-PortListening -port $Port) -or (Test-Path $WatchdogPidFile) -or (Test-Path $ServerPidFile)) {
  Write-Host '      Phat hien server cu dang chay - dang dung de nap ban build moi...' -ForegroundColor DarkYellow
  Set-Content -Path $StopFlagFile -Value 'stop' -Encoding ASCII
  foreach ($pidFile in @($WatchdogPidFile, $ServerPidFile)) {
    if (Test-Path $pidFile) {
      $oldPid = (Get-Content -Path $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
      if ($oldPid -and $oldPid -match '^\d+$') {
        & cmd.exe /c "taskkill /F /T /PID $oldPid >nul 2>&1"
      }
      Remove-Item -Force $pidFile -ErrorAction SilentlyContinue
    }
  }
  try {
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
      Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
    }
  } catch {}

  for ($w = 0; $w -lt 10; $w++) {
    if (-not (Test-PortListening -port $Port)) { break }
    Start-Sleep -Milliseconds 500
  }
}

if (Test-Path $StopFlagFile) {
  Remove-Item -Force $StopFlagFile -ErrorAction SilentlyContinue
}

Start-Process -FilePath 'wscript.exe' -ArgumentList '//B', '//Nologo', "`"$RunHiddenVbs`"" | Out-Null

$healthy = $false
$healthInfo = $null
for ($i = 0; $i -lt 30; $i++) {
  try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
    if ($resp.ok) {
      $healthy = $true
      $healthInfo = $resp
      break
    }
  } catch {}
  Start-Sleep -Milliseconds 1000
}

$lanIp = Get-LanIp

Write-Host ''
Write-Host '======================================================' -ForegroundColor Green
if ($healthy) {
  Write-Host "   HOAN TAT! SOPA POS v$($healthInfo.version) DANG CHAY NGAM" -ForegroundColor Green
} else {
  Write-Host '   DA CAI DAT XONG NHUNG SERVER CHUA PHAN HOI HEALTH' -ForegroundColor Red
  Write-Host "   Kiem tra log tai: $LogDir\server.log" -ForegroundColor Yellow
}
Write-Host '======================================================' -ForegroundColor Green
Write-Host " - Tren may tinh nay:       http://localhost:$Port" -ForegroundColor White
if ($lanIp) {
  Write-Host " - Dien thoai cung Wi-Fi:   http://${lanIp}:$Port" -ForegroundColor Cyan
}
Write-Host " - Tu dong chay khi mo may: $StartupShortcut" -ForegroundColor Gray
Write-Host " - File log server:         $LogDir\server.log" -ForegroundColor Gray
Write-Host " - Dua ra Internet (4G/5G): Chay local\start-tunnel.bat" -ForegroundColor Gray
Write-Host " - Sao luu du lieu:         Chay local\backup-db.bat" -ForegroundColor Gray
Write-Host " - Tam dung server:         Chay local\stop-server.bat" -ForegroundColor Gray
Write-Host '======================================================' -ForegroundColor Green

if (-not $healthy) {
  exit 1
}

if (-not $Unattended) {
  Start-Process "http://localhost:$Port"
}
