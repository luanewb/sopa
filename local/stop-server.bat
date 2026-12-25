@echo off
chcp 65001 >nul
title SOPA POS - Dung server local
echo Dang dung SOPA POS Local (port 5180)...
if not exist "%~dp0logs" mkdir "%~dp0logs"
echo stop> "%~dp0logs\stop.flag"

if exist "%~dp0logs\watchdog.pid" (
  set /p WPID=<"%~dp0logs\watchdog.pid"
  if defined WPID taskkill /F /T /PID %WPID% >nul 2>&1
  del /f /q "%~dp0logs\watchdog.pid" >nul 2>&1
)

if exist "%~dp0logs\server.pid" (
  set /p SPID=<"%~dp0logs\server.pid"
  if defined SPID taskkill /F /T /PID %SPID% >nul 2>&1
  del /f /q "%~dp0logs\server.pid" >nul 2>&1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$conns = Get-NetTCPConnection -LocalPort 5180 -State Listen -ErrorAction SilentlyContinue; foreach ($c in $conns) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }"

if exist "%~dp0logs\stop.flag" del /f /q "%~dp0logs\stop.flag" >nul 2>&1
echo Da dung server SOPA POS Local thanh cong.
if not "%SOPA_UNATTENDED%"=="1" pause
