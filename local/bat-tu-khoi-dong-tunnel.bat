@echo off
chcp 65001 >nul
title SOPA POS - Bat tu khoi dong Cloudflare Tunnel
if not exist "%~dp0tunnel-token.txt" (
  echo Chua tim thay file local\tunnel-token.txt!
  echo Vui long xem HUONG-DAN-LOCAL-VA-ONLINE.md de lay token Cloudflare Tunnel co dinh.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$wsh=New-Object -ComObject WScript.Shell; $dst=Join-Path ([Environment]::GetFolderPath('Startup')) 'SOPA-POS-Tunnel.lnk'; $s=$wsh.CreateShortcut($dst); $s.TargetPath='wscript.exe'; $s.Arguments='//B //Nologo \"' + (Join-Path '%~dp0'.TrimEnd('\') 'run-tunnel-hidden.vbs') + '\"'; $s.WorkingDirectory='%~dp0'.TrimEnd('\'); $s.Description='Tu khoi dong Cloudflare Tunnel cho SOPA POS'; $s.Save(); Write-Host ('Da bat tu khoi dong Tunnel tai: ' + $dst) -ForegroundColor Green"
echo Dang khoi chay Tunnel ngam ngay bay gio...
start "" wscript.exe //B //Nologo "%~dp0run-tunnel-hidden.vbs"
echo Hoan tat!
pause
