@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing packages...
  call npm install
)
echo Starting Server Farm Idler...
start "" http://localhost:5173/
call npm run dev -- --port 5173 --strictPort
pause
