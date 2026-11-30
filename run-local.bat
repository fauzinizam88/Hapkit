@echo off
setlocal
cd /d "%~dp0gui-src"

where npm >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & pause & exit /b 1)

if not exist node_modules (
  echo Installing dependencies...
  call npm install || (echo npm install failed. & pause & exit /b 1)
)

echo Building the app...
call npm run build || (echo Build failed. & pause & exit /b 1)

echo Starting Haptic Force Engine...
call npx electron main.js
endlocal
