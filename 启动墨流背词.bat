@echo off
chcp 65001 >nul
cd /d "C:\Users\IKUN\.gemini\antigravity\scratch\memoflow"
set "PATH=C:\Users\IKUN\AppData\Local\Programs\nodejs;%PATH%"
echo Starting Gemi words on http://localhost:5173 ...
start "" cmd /c "timeout /t 2 /nobreak >nul & start "" http://localhost:5173"
"C:\Users\IKUN\AppData\Local\Programs\nodejs\node.exe" node_modules\vite\bin\vite.js --host --port 5173
pause
