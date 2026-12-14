@echo off
rem Double-click to run the Tauri build of ChairioChat (lighter shell than Electron): pulls the latest code, rebuilds if changed, starts it.
rem First run: installs Rust + Microsoft C++ build tools if missing (winget, about 5 GB, asks first) and builds for a few minutes.
rem Later updates rebuild in seconds. start.bat still runs the Electron version; both share chat logs, not settings.
rem Runs from a temp copy so git pull can replace this file safely mid-run.
if not "%~1"=="run" (copy /y "%~f0" "%TEMP%\chairiochat-tauri-start.bat" >nul & call "%TEMP%\chairiochat-tauri-start.bat" run "%~dp0" & exit /b)
cd /d "%~2"
set EXE=%~2src-tauri\target\release\chairiochat.exe
if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>&1 || goto install
:installed

for /f %%i in ('git rev-parse HEAD') do set OLD=%%i
rem npm install sometimes rewrites package-lock.json; that would block every later pull, so drop local edits to it.
git checkout -- package-lock.json >nul 2>&1
rem Updates come on the tauri branch: switch to it once (keeps nothing local except package-lock.json, reset above).
git fetch -q origin tauri
git checkout -q tauri 2>nul || git checkout -q -b tauri --track origin/tauri
git pull --ff-only origin tauri || echo Could not update. Starting the version you have.
for /f %%i in ('git rev-parse HEAD') do set NEW=%%i
if not exist node_modules set OLD=none
if not exist "%EXE%" set OLD=none
if not "%OLD%"=="%NEW%" (
  call npm install || goto fail
  rem The exe can't be replaced while it runs, so close it first. Your data is already saved.
  taskkill /im chairiochat.exe >nul 2>&1
  timeout /t 2 /nobreak >nul
  taskkill /im chairiochat.exe /f >nul 2>&1
  call npx tauri build --no-bundle || goto fail
)
rem The Electron version from this folder uses the same overlay port, so close it.
powershell -NoProfile -Command "Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '%~2*' } | Stop-Process -Force" >nul 2>&1
start "" "%EXE%"
exit /b

:install
echo.
echo The Tauri build needs Rust and the Microsoft C++ build tools. One-time install, about 5 GB.
choice /m "Install them now with winget"
if errorlevel 2 goto fail
winget install --id Rustlang.Rustup -e --accept-source-agreements --accept-package-agreements
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --accept-source-agreements --accept-package-agreements --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
rustup default stable >nul 2>&1
where cargo >nul 2>&1 || goto fail
goto installed

:fail
echo Update failed. Send Claude a screenshot of this window.
pause
