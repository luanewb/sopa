@echo off
chcp 65001 >nul
title SOPA POS - Sao luu Database Local
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop'; $localDir='%~dp0'.TrimEnd('\'); $root=Split-Path -Parent $localDir; $src=Join-Path $root '.wrangler\state\v3\d1'; if(-not (Test-Path $src)){ Write-Host 'Khong tim thay du lieu local tai:' $src -ForegroundColor Red; exit 1 }; $stamp=(Get-Date).ToString('yyyyMMdd-HHmmss'); $dst=Join-Path $localDir ('backups\sopa-db-' + $stamp); New-Item -ItemType Directory -Force -Path $dst | Out-Null; Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force; $bytes=(Get-ChildItem -Recurse -File $dst | Measure-Object Length -Sum).Sum; $mb=[math]::Round($bytes/1MB,2); Write-Host 'Sao luu thanh cong!' -ForegroundColor Green; Write-Host ('Thu muc: ' + $dst); Write-Host ('Dung luong: ' + $mb + ' MB')"
echo.
if not "%SOPA_UNATTENDED%"=="1" pause
