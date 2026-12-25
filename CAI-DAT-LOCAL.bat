@echo off
chcp 65001 >nul
title SOPA POS - Cai dat va Tu khoi dong Local
if "%SOPA_UNATTENDED%"=="1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0local\setup-local.ps1" -Unattended
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0local\setup-local.ps1"
  echo.
  pause
)
