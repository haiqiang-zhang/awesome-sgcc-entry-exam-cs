@echo off
cd /d "%~dp0"
where npm >nul 2>nul || (echo Please install Node.js 24 or newer. & pause & exit /b 1)
call npm start
if errorlevel 1 pause
