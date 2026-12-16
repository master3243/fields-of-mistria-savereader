@echo off
cd /d "%~dp0" || exit /b 1
git add . && git amend && git push -f
