@echo off
rem Puts the new files of ressources\ in place (see tools\update-resources.py).
rem Double-click it, or "update-resources.bat --all" to process everything again.
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8

python -c "import PIL, numpy" >nul 2>nul
if errorlevel 1 (
    echo Il faut Python avec Pillow et NumPy :  pip install pillow numpy
    pause
    exit /b 1
)

python -u tools\update-resources.py %*
if errorlevel 1 echo. & echo ECHEC : voir le message ci-dessus.
exit
