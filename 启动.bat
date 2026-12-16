@echo off
chcp 936 >nul
setlocal
title wwdm-cyui 创作台 - 7861
set "ROOT=%~dp0"
cd /d "%ROOT%"

set "PORT=7861"
set "PY=%ROOT%.venv\Scripts\python.exe"
if not exist "%PY%" set "PY=D:\python312\python.exe"

if not exist "%PY%" (
  echo.
  echo [错误] 未找到 Python 解释器。
  echo         期望：%ROOT%.venv\Scripts\python.exe
  echo         或：  D:\python312\python.exe
  echo.
  pause
  exit /b 1
)

if not exist "%ROOT%app.py" (
  echo.
  echo [错误] 当前目录没有 app.py：%ROOT%
  echo.
  pause
  exit /b 1
)

netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if not errorlevel 1 (
  echo.
  echo [提示] 端口 %PORT% 已被占用，可能已在运行：
  echo        http://127.0.0.1:%PORT%
  echo.
  pause
  exit /b 0
)

echo ============================================
echo  目录：%ROOT%
echo  解释器：%PY%
echo  端口：%PORT%
echo  地址：http://127.0.0.1:%PORT%
echo  Ctrl+C 停止服务
echo ============================================
echo.

"%PY%" app.py

echo.
echo 服务已退出，退出码 %errorlevel%
pause
