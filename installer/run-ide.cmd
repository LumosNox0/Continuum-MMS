@echo off
setlocal
set "APPDIR=%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Continuum-MMS requires Node.js 20 or newer on PATH.
  echo Please install Node.js from https://nodejs.org/ and launch again.
  pause
  exit /b 1
)

node "%APPDIR%launch.mjs" %*
