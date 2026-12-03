@echo off
rem Double-click to run ChatDeck: removes old installed copies, pulls the latest code, rebuilds if changed, starts the app.
rem Runs from a temp copy so git pull can replace this file safely mid-run.
if not "%~1"=="run" (copy /y "%~f0" "%TEMP%\chatdeck-start.bat" >nul & call "%TEMP%\chatdeck-start.bat" run "%~dp0" & exit /b)
cd /d "%~2"
set EXE=%~2node_modules\electron\dist\electron.exe

rem Old installer versions (per-user and all-users): close them, uninstall silently. Settings are kept.
taskkill /im ChatDeck.exe /f >nul 2>&1
for %%u in ("%LOCALAPPDATA%\Programs\ChatDeck\Uninstall ChatDeck.exe" "%ProgramFiles%\ChatDeck\Uninstall ChatDeck.exe") do if exist %%u (
  echo Removing old installed ChatDeck...
  start "" /wait %%u /S
)

for /f %%i in ('git rev-parse HEAD') do set OLD=%%i
rem npm install sometimes rewrites package-lock.json; that would block every later pull, so drop local edits to it.
git checkout -- package-lock.json >nul 2>&1
git pull --ff-only || echo Could not update. Starting the version you have.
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
