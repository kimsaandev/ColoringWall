@echo off
setlocal
pushd "%~dp0" || exit /b 1
if exist "runtime\node.exe" goto portable

node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 or newer with npm, or use the Windows x64 release.
  goto failed
)
if not exist "node_modules\ws\package.json" goto install
if exist "node_modules\qrcode\package.json" goto source

:install
echo Installing dependencies for the first run...
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto failed

:source
node.exe server.js
goto done

:portable
"runtime\node.exe" server.cjs

:done
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo Coloring Wall could not start. Check the message above.
pause
popd
exit /b 1
