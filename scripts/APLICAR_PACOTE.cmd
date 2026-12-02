@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul 2>&1
title NKWAY - Aplicar pacote atual
set "SCRIPT="
set "NODE="
if exist "%~dp0aplicar-pacote-mobile.mjs" set "SCRIPT=%~dp0aplicar-pacote-mobile.mjs"
if not defined SCRIPT if exist "%~dp0scripts\aplicar-pacote-mobile.mjs" set "SCRIPT=%~dp0scripts\aplicar-pacote-mobile.mjs"
if not defined SCRIPT if exist "%~dp0e7-e8\scripts\aplicar-pacote-mobile.mjs" set "SCRIPT=%~dp0e7-e8\scripts\aplicar-pacote-mobile.mjs"
if not defined SCRIPT if exist "%~dp0..\aplicar-pacote-mobile.mjs" set "SCRIPT=%~dp0..\aplicar-pacote-mobile.mjs"
if not defined SCRIPT if exist "%~dp0..\scripts\aplicar-pacote-mobile.mjs" set "SCRIPT=%~dp0..\scripts\aplicar-pacote-mobile.mjs"
if not defined SCRIPT (
  echo [ERRO] Nao encontrei aplicar-pacote-mobile.mjs. Extraia a entrega completa.
  if not defined CI pause
  exit /b 1
)
where node >nul 2>&1 && set "NODE=node"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE (
  echo [ERRO] Node.js nao encontrado. Instale Node.js LTS e abra este arquivo novamente.
  if not defined CI pause
  exit /b 1
)
"%NODE%" "%SCRIPT%" %*
set "ERRO=%ERRORLEVEL%"
if not defined CI pause
endlocal & exit /b %ERRO%
