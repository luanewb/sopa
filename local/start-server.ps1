$ErrorActionPreference = 'Continue'
$Port = 5180
$ProjectDir = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $PSScriptRoot 'logs'
$WatchdogLogFile = Join-Path $LogDir 'watchdog.log'
$LogFile = Join-Path $LogDir 'server.log'
$LogOldFile = Join-Path $LogDir 'server.log.old'
$WatchdogPidFile = Join-Path $LogDir 'watchdog.pid'
$ServerPidFile = Join-Path $LogDir 'server.pid'
$StopFlagFile = Join-Path $LogDir 'stop.flag'

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-WatchdogLog([string]$msg) {
  $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
  Add-Content -Path $WatchdogLogFile -Value "[$ts] [watchdog] $msg" -Encoding UTF8 -ErrorAction SilentlyContinue
}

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

if (Test-PortListening -port $Port) {
  Write-WatchdogLog "Port $Port is already listening. Exiting duplicate watchdog."
  exit 0
}

Set-Content -Path $WatchdogPidFile -Value $PID -Encoding ASCII
$env:WRANGLER_HIDE_BANNER = 'true'
$env:CI = 'true'
Set-Location $ProjectDir

Write-WatchdogLog "Starting SOPA POS Local watchdog (PID=$PID) in $ProjectDir"

while ($true) {
  if (Test-Path $StopFlagFile) {
    Remove-Item -Force $StopFlagFile -ErrorAction SilentlyContinue
    Remove-Item -Force $ServerPidFile -ErrorAction SilentlyContinue
    Remove-Item -Force $WatchdogPidFile -ErrorAction SilentlyContinue
    Write-WatchdogLog "Stop flag detected. Exiting watchdog cleanly."
    exit 0
  }

  # Rotate log file if > 5 MB
  if ((Test-Path $LogFile) -and ((Get-Item $LogFile).Length -gt 5242880)) {
    Move-Item -Force -Path $LogFile -Destination $LogOldFile -ErrorAction SilentlyContinue
  }

  # Ensure build output exists
  $WorkerEntry = Join-Path $ProjectDir 'dist\sopa_pos\index.js'
  if (-not (Test-Path $WorkerEntry)) {
    Write-WatchdogLog "Build output missing. Running npm run build..."
    & cmd.exe /c "npm run build >> `"$LogFile`" 2>&1"
    if ($LASTEXITCODE -ne 0) {
      Write-WatchdogLog "Build failed (exit=$LASTEXITCODE). Retrying in 10s..."
      Start-Sleep -Seconds 10
      continue
    }
  }

  Write-WatchdogLog "Launching local production server on port $Port..."
  $ErrLogFile = Join-Path $LogDir 'server.err.log'
  if ((Test-Path $ErrLogFile) -and ((Get-Item $ErrLogFile).Length -gt 5242880)) {
    Move-Item -Force -Path $ErrLogFile -Destination (Join-Path $LogDir 'server.err.log.old') -ErrorAction SilentlyContinue
  }

  $proc = Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/c', 'npm run start:local' `
    -WorkingDirectory $ProjectDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $LogFile `
    -RedirectStandardError $ErrLogFile `
    -PassThru

  Set-Content -Path $ServerPidFile -Value $proc.Id -Encoding ASCII
  Write-WatchdogLog "Server launched (PID=$($proc.Id))."
  $proc.WaitForExit()
  $exitCode = $proc.ExitCode
  Write-WatchdogLog "Server exited (exit=$exitCode)."

  if (Test-Path $StopFlagFile) {
    Remove-Item -Force $StopFlagFile -ErrorAction SilentlyContinue
    Remove-Item -Force $ServerPidFile -ErrorAction SilentlyContinue
    Remove-Item -Force $WatchdogPidFile -ErrorAction SilentlyContinue
    Write-WatchdogLog "Stop flag detected after exit. Watchdog stopped."
    exit 0
  }

  Write-WatchdogLog "Restarting server in 5 seconds..."
  Start-Sleep -Seconds 5
}
