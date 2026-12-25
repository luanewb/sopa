@echo off
chcp 65001 >nul
title SOPA POS - Mo cong LAN 5180 (Firewall)
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Dang yeu cau quyen Administrator de mo cong LAN 5180...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "Remove-NetFirewallRule -DisplayName 'SOPA POS Local (5180)' -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName 'SOPA POS Local (5180)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5180 -Profile Private,Domain | Out-Null; Write-Host 'Da mo cong TCP 5180 thanh cong! Dien thoai cung Wi-Fi co the truy cap ngay.' -ForegroundColor Green"
echo.
pause
