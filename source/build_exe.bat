@echo off
rem Rebuilds "StockBay.exe" (in the folder above this one) from stock_room.py, stock_store.py and ui\.
rem Needs Python with: pip install pyinstaller pywebview openpyxl
rem Close the app before building: Windows won't let a running .exe be replaced.
cd /d "%~dp0"
python -m PyInstaller --noconfirm --onefile --windowed --name "StockBay" ^
  --icon "%~dp0ui\icon.ico" --add-data "%~dp0ui;ui" ^
  --hidden-import stock_store --collect-all webview ^
  --distpath "%~dp0.." --workpath "%TEMP%\stockbay_build" --specpath "%TEMP%\stockbay_build" ^
  stock_room.py
if exist "%~dp0__pycache__" rmdir /s /q "%~dp0__pycache__"
pause
