@echo off
chcp 65001 >nul
setlocal
title Market Radar
pushd "%~dp0盘面雷达"
if errorlevel 1 goto missing
where python.exe >nul 2>nul
if errorlevel 1 goto usepy
python.exe -B -X utf8 server.py --open
goto done
:usepy
py.exe -3 -B -X utf8 server.py --open
:done
if errorlevel 1 pause
popd
exit /b
:missing
echo 请将启动脚本与盘面雷达文件夹放在同一个目录下。
pause
