@echo off
setlocal
cd /d "%~dp0"
set "PPDB_MODE=simulasi"
set "PORT=4173"
node tools\buka.mjs
if errorlevel 1 pause
