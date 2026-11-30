@echo off
cd /d "%~dp0"
set "PYTHONPATH="
set "PYTHONHOME="
set "PYTHONNOUSERSITE=1"
set "PYTHONIOENCODING=utf-8"
set "TORCH_HOME=%CD%\models"
set "SHOWCUE_DEMUCS_CACHE=%CD%\models\hub\checkpoints"
set "NUMBA_CACHE_DIR=%CD%\cache\numba"
if /i "%~1"=="--serve-only" goto serve
start "" powershell.exe -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 30;$i++){try{Invoke-RestMethod 'http://127.0.0.1:8021/api/health' -TimeoutSec 1 | Out-Null;Start-Process 'http://127.0.0.1:8021/';break}catch{Start-Sleep -Seconds 1}}"
:serve
runtime\python.exe -B -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8021
if errorlevel 1 pause
