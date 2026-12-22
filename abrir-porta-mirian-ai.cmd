@echo off
chcp 65001 >nul
title Mirian AI - porta de teste 5173
cd /d "%~dp0frontend"
echo.
echo  Abrindo a Mirian AI em modo somente consulta, com a agenda real.
echo  Nada pode ser gravado por esta porta. Para encerrar, feche as duas janelas.
echo.
start "Mirian AI - funcao de consulta" powershell -NoExit -NoProfile -ExecutionPolicy Bypass -File "%~dp0frontend\supabase\functions\run-mirian-ai-readonly.ps1"
echo  No notebook:  http://localhost:5173/admin
echo  No celular:   use o endereco "Network" abaixo, com /admin no final, no mesmo Wi-Fi.
echo.
call npx vite --mode porta
pause
