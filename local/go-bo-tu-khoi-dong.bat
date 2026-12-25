@echo off
chcp 65001 >nul
title SOPA POS - Go bo tu khoi dong
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"

if exist "%STARTUP_DIR%\SOPA-POS-Local.lnk" (
  del /f /q "%STARTUP_DIR%\SOPA-POS-Local.lnk"
  echo Da go bo tu khoi dong SOPA-POS-Local.lnk
) else (
  echo Khong tim thay SOPA-POS-Local.lnk trong thu muc Startup.
)

if exist "%STARTUP_DIR%\SOPA-POS-Tunnel.lnk" (
  del /f /q "%STARTUP_DIR%\SOPA-POS-Tunnel.lnk"
  echo Da go bo tu khoi dong SOPA-POS-Tunnel.lnk
)

echo.
if not "%SOPA_UNATTENDED%"=="1" pause
