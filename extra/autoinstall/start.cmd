@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "ENV_DIR=%LOCALAPPDATA%\FireLamp\USB-Tools"
set "PY=%ENV_DIR%\Scripts\python.exe"
if exist "%PY%" goto packages
set "LAUNCHER=py -3"
where py >nul 2>&1 || set "LAUNCHER=python"
%LAUNCHER% -I -X utf8 -c "import sys; sys.exit(sys.version_info < (3, 10))" || goto python_required
%LAUNCHER% -I -X utf8 -m venv "%ENV_DIR%" || goto failed
:packages
"%PY%" -I -X utf8 -m pip install --disable-pip-version-check -r requirements.txt || goto failed
"%PY%" -I -X utf8 installer.py %*
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
:python_required
echo Установите Python 3.10 или новее с python.org и повторите запуск.
goto failed
:failed
echo Установщик не запущен. Проверьте Python и доступ к интернету при первом запуске.
pause
exit /b 1
