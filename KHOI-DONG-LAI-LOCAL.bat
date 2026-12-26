@echo off
chcp 65001 >nul
title SOPA POS - Khoi dong lai server local

set "ORIG_UNATTENDED=%SOPA_UNATTENDED%"
set "SOPA_UNATTENDED=1"
call "%~dp0local\stop-server.bat"

echo Dang doi 2 giay truoc khi khoi dong lai...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Sleep -Seconds 2"

echo Dang khoi dong lai SOPA POS Local (port 5180)...
wscript.exe "%~dp0local\run-hidden.vbs"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ok = $false; for ($i = 0; $i -lt 25; $i++) { Start-Sleep -Seconds 1; try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5180/api/health' -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {} }; if ($ok) { Write-Host 'Thanh cong! Server SOPA POS Local da san sang tai http://localhost:5180'; Write-Host 'Hay quay lai trinh duyet va bam Ctrl + F5.' } else { Write-Host 'CANH BAO: Chua ket noi duoc http://localhost:5180 sau 25 giay. Hay kiem tra local\logs\watchdog.log va local\logs\server.err.log.'; exit 1 }"

set "SOPA_UNATTENDED=%ORIG_UNATTENDED%"
if not "%ORIG_UNATTENDED%"=="1" pause
