@echo off
setlocal DisableDelayedExpansion
set "LAUNCHER_EXIT_CODE=1"
set "LAUNCHER_LOG="
if not exist "%~dp0Start-WoWCompanion.ps1" (
    echo Companion launcher was not found beside this file.
    goto launch_failed
)
if not exist "%~dp0logs" mkdir "%~dp0logs"
:select_log
set "LAUNCHER_LOG=%~dp0logs\launcher-%RANDOM%-%RANDOM%.log"
if exist "%LAUNCHER_LOG%" goto select_log
type nul >"%LAUNCHER_LOG%" || goto launch_failed
set "LAUNCHER_INDEX=%~dp0logs\latest-launcher-log.txt"
setlocal EnableDelayedExpansion
>"!LAUNCHER_INDEX!" echo !LAUNCHER_LOG!
endlocal
powershell.exe -NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0Start-WoWCompanion.ps1" %* >>"%LAUNCHER_LOG%" 2>&1
set "LAUNCHER_EXIT_CODE=%errorlevel%"
if "%LAUNCHER_EXIT_CODE%"=="0" exit /b 0

:launch_failed
echo WoW Companion startup failed. Exit code: %LAUNCHER_EXIT_CODE%
if defined LAUNCHER_LOG echo Launcher log: "%LAUNCHER_LOG%"
if /i "%WOW_COMPANION_NO_ERROR_DIALOG%"=="1" exit /b %LAUNCHER_EXIT_CODE%
powershell.exe -NoLogo -NoProfile -WindowStyle Hidden -Command "Add-Type -AssemblyName System.Windows.Forms; $message = 'WoW Companion could not start.' + [Environment]::NewLine + 'Exit code: ' + $env:LAUNCHER_EXIT_CODE; if ($env:LAUNCHER_LOG) { $message += [Environment]::NewLine + 'Launcher log: ' + $env:LAUNCHER_LOG }; [System.Windows.Forms.MessageBox]::Show($message, 'WoW Companion startup failed', 'OK', 'Error') | Out-Null"
exit /b %LAUNCHER_EXIT_CODE%
