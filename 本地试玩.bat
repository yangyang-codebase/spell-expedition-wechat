@echo off
rem Black Rogue local play: starts the Vite dev server and opens the browser.
rem Keep this file ASCII-only so cmd.exe reads it correctly on Chinese Windows.
setlocal
cd /d "%~dp0"
set "NODE_EXE="
for /f "delims=" %%I in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
if not defined NODE_EXE for /d %%D in ("%LOCALAPPDATA%\OpenAI\Codex\runtimes\cua_node\*") do if exist "%%D\bin\node.exe" set "NODE_EXE=%%D\bin\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE goto no_node
if not exist "node_modules\vite\bin\vite.js" goto no_modules
echo [Black Rogue] Node: "%NODE_EXE%"
echo [Black Rogue] Opening http://127.0.0.1:5173/ in your browser.
echo [Black Rogue] Add ?safe=notch to the address to simulate a notched phone.
echo [Black Rogue] Keep this window open while playing. Close it to stop the server.
"%NODE_EXE%" node_modules\vite\bin\vite.js --host 127.0.0.1 --port 5173 --open
pause
exit /b 0
:no_node
echo [Black Rogue] Node.js was not found. Install Node.js 22 or newer from https://nodejs.org and run this file again.
echo [Black Rogue] Without Node.js you can still open the offline HTML file in the dist folder.
pause
exit /b 1
:no_modules
echo [Black Rogue] node_modules is missing. Run "npm install" in this folder first.
pause
exit /b 1
