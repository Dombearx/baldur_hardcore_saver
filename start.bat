@echo off
chcp 65001 >nul
cd /d "%~dp0"
title BG3 Honor Saver

where node >nul 2>nul
if errorlevel 1 (
  echo Nie znaleziono Node.js. Zainstaluj wersje LTS ze strony https://nodejs.org i uruchom ponownie.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Instaluje zaleznosci - to potrwa chwile...
  call npm install || goto :error
)

if not exist "dist\web\index.html" (
  echo Buduje aplikacje...
  call npm run build || goto :error
)

echo Uruchamiam BG3 Honor Saver. Okno mozna zminimalizowac - zamkniecie konczy prace programu.
node dist\server\index.js
goto :eof

:error
echo.
echo Cos poszlo nie tak. Przewin log powyzej i sprawdz komunikat bledu.
pause
exit /b 1
