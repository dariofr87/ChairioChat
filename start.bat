@echo off
rem Double-click to run ChatDeck: pulls the latest code from GitHub, rebuilds if anything changed, starts the app.
cd /d "%~dp0"
set EXE=%~dp0node_modules\electron\dist\electron.exe
for /f %%i in ('git rev-parse HEAD') do set OLD=%%i
git pull --ff-only
for /f %%i in ('git rev-parse HEAD') do set NEW=%%i
if not exist node_modules set OLD=none
if not exist dist\index.html set OLD=none
if not exist "%EXE%" set OLD=none
if not "%OLD%"=="%NEW%" (
  call npm install || goto fail
  if not exist "%EXE%" call node node_modules\electron\install.js
  if not exist "%EXE%" goto fail
  call npm run build || goto fail
)
start "" "%EXE%" .
exit /b
:fail
echo Update failed. Send Claude a screenshot of this window.
pause
