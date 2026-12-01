@echo off
setlocal
cd /d "%~dp0"
set "PORTION_PY=%LOCALAPPDATA%\Portion\runtime\Scripts\python.exe"
if exist "%PORTION_PY%" goto dependencies
py -3 -m venv "%LOCALAPPDATA%\Portion\runtime"
if errorlevel 1 goto failed
:dependencies
"%PORTION_PY%" -c "import cryptography.x509, qrcode.image.svg" 2>nul
if errorlevel 1 (
  "%PORTION_PY%" -m pip install -r windows\requirements.txt
  if errorlevel 1 goto failed
)
"%PORTION_PY%" -B windows\host.py
if not errorlevel 1 exit /b 0
:failed
echo Install Python 3.10 or later with the Windows Python launcher, and check the message above.
pause
exit /b 1
