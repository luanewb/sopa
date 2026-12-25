@echo off
chcp 65001 >nul
title SOPA POS - Cloudflare Tunnel (Online 4G/5G)

set "CF_BIN="
where cloudflared >nul 2>&1 && set "CF_BIN=cloudflared"
if not defined CF_BIN if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "CF_BIN=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
if not defined CF_BIN if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "CF_BIN=%ProgramFiles%\cloudflared\cloudflared.exe"

if not defined CF_BIN (
  echo Chua tim thay cong cu cloudflared tren may tinh.
  echo Ban co muon tu dong cai bang winget khong? (Y/N)
  set /p "ANS=Chon: "
  if /i "%ANS%"=="Y" (
    winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
    if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "CF_BIN=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
    if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "CF_BIN=%ProgramFiles%\cloudflared\cloudflared.exe"
    where cloudflared >nul 2>&1 && set "CF_BIN=cloudflared"
  )
)

if not defined CF_BIN (
  echo.
  echo Vui long tai cloudflared tai: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
  pause
  exit /b 1
)

set "TOKEN_FILE=%~dp0tunnel-token.txt"
set "CF_TOKEN="
if exist "%TOKEN_FILE%" (
  set /p CF_TOKEN=<"%TOKEN_FILE%"
)

if defined CF_TOKEN (
  echo ======================================================
  echo  Dang ket noi Cloudflare Tunnel co dinh (ten mien rieng)
  echo  Nhan Ctrl+C de dung tunnel.
  echo ======================================================
  "%CF_BIN%" tunnel run --token %CF_TOKEN%
) else (
  echo ======================================================
  echo  Dang tao link Online nhanh mien phi qua Cloudflare Tunnel
  echo  Cho vai giay se hien link https://....trycloudflare.com
  echo  Giu cua so nay mo de truy cap tu dien thoai (4G/5G).
  echo ======================================================
  "%CF_BIN%" tunnel --url http://localhost:5180
)
pause
