@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install Node.js 20 or newer from https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing Coding Gyan dependencies for first run...
  call npm install
  if errorlevel 1 pause & exit /b 1
)
echo Starting Coding Gyan at http://localhost:3000
call npm start
pause
