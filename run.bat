@echo off
REM LLM Council - Local Startup Script for Windows

echo.
echo ========================================
echo  LLM Council - Starting Local Instance
echo ========================================
echo.

REM Load .env file if it exists
if exist .env (
    echo Loading environment from .env file...
    for /f "tokens=1,2 delims==" %%A in (.env) do (
        if "%%A"=="OPENROUTER_API_KEY" set OPENROUTER_API_KEY=%%B
    )
)

REM Check if OPENROUTER_API_KEY is set
if not defined OPENROUTER_API_KEY (
    echo ERROR: OPENROUTER_API_KEY not found!
    echo.
    echo Please create a .env file in this folder with:
    echo   OPENROUTER_API_KEY=your_api_key_here
    echo.
    echo Get your API key from: https://openrouter.ai/
    echo.
    pause
    exit /b 1
)

echo [1/3] Starting Backend (Port 8000)...
start "LLM Council - Backend" cmd /k "cd /d %~dp0 && uv run python -m backend.main"

echo [2/3] Starting Frontend (Port 5000)...
timeout /t 2 /nobreak
start "LLM Council - Frontend" cmd /k "cd /d %~dp0\frontend && npm run dev"

echo [3/3] Opening browser...
timeout /t 3 /nobreak

REM Open browser to localhost:5000
start http://localhost:5000

echo.
echo ========================================
echo  Services starting!
echo  Frontend: http://localhost:5000
echo  Backend:  http://localhost:8000
echo ========================================
echo.
echo Close the command windows above when you want to stop the servers.
echo.
pause
