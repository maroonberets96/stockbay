# StockBay

**StockBay** is a lightweight desktop office stock room and consumables manager built with Python and `pywebview` (Microsoft Edge WebView2). It replaces manual inventory spreadsheets for paper, stationery, cleaning materials, and office supplies — running completely offline with no server or database install required.

## Features

- **Stock List & Item Drawer**: Browse and filter items by category or location, search instantly, and open any item to take stock out, add deliveries, record a shelf count, edit details, view usage rate and estimated run-out date, or reverse a mistaken movement.
- **Take Out & Add Stock**: Record multiple items in a single movement (`T` to take out, `R` to add stock). Supports pack/carton deliveries (e.g., entering 2 cartons of 24 adds 48 shelf units) while preventing stock levels from dropping below zero.
- **Low Stock & Reorder List**: Automatically flags items at or below their minimum threshold (emptiest first) with suggested reorder quantities and a one-click **Copy reorder list** action ready to paste into an email.
- **Activity Log**: Track every stock-in, stock-out, and count movement over any period, with breakdowns of top consumers and most-used items.
- **Stock-Take Mode**: Enter shelf counts room by room with live variance highlights and minimum-level editing. In-progress counts are preserved if the app closes, and **Print count sheet** generates a paper checklist.
- **Barcode Shelf Labels**: Print shelf labels formatted for Avery L7163 sheets (14 per A4 page, starting at any slot on a part-used sheet). Each label includes a barcode that a USB barcode scanner can scan directly into the app to open the item.
- **Locations & Lists Management**: Add, rename, or remove locations, categories, and units with automatic updates across items.
- **Excel Export**: Export the stock list, reorder list, and full activity log as a multi-sheet `.xlsx` workbook.
- **Keyboard Shortcuts**: `T` take out · `R` add stock · `N` new item · `/` search · `E` edit · `C` count (item open) · `Esc` close · `Ctrl+Enter` save.

## Project Structure

```text
stockbay/
├── requirements.txt        # Python runtime dependencies
├── source/
│   ├── stock_room.py       # pywebview desktop entrypoint and JS-Python API
│   ├── stock_store.py      # CSV storage, movement ledger, daily backups, Excel export
│   ├── import_excel.py     # One-off spreadsheet importer
│   ├── build_exe.bat       # PyInstaller build script for StockBay.exe
│   └── ui/
│       ├── index.html      # Single-page UI shell
│       ├── app.css         # Light/dark themed styling and print styles
│       ├── app.js          # Frontend views, drawers, modals, label printing
│       ├── logo.png        # Light-mode logo
│       ├── logo-dark.png   # Dark-mode logo
│       └── icon.ico        # Application icon
├── data/                   # Created on first run (items.csv, movements.csv, settings.json)
└── backups/                # Automatic daily CSV backups (last 60 kept)
```

## Quick Start

Requires Python 3.10+ on Windows 10 or 11 (uses the Microsoft Edge WebView2 runtime pre-installed on Windows 11).

```powershell
pip install -r requirements.txt
python source/stock_room.py
```

## Building the `.exe`

```powershell
pip install pyinstaller
source\build_exe.bat
```

This creates a standalone `StockBay.exe` in the repository root. Close any running instance before rebuilding so Windows can replace the executable.

## Data Storage

All records are stored locally in plain files next to `StockBay.exe` (or in the repository root when running from source):

| File / Folder | Purpose |
|---|---|
| `data/items.csv` | Item catalogue, minimum levels, pack sizes, and computed stock quantities |
| `data/movements.csv` | Append-style ledger of every `In`, `Out`, and `Count` movement |
| `data/settings.json` | Custom locations, categories, units, theme preference, and ID counters |
| `backups/` | Automatic copy of both CSVs before the first change each day (last 60 kept) |

Stock levels in `items.csv` are calculated from `movements.csv`, so always adjust stock inside the app rather than editing the CSV in Excel. Atomic temp-file writes and external-change reloads protect against sync locks.

## Excel Import

To migrate an existing inventory spreadsheet (`Store_Inventory_Template.xlsx` with an `Inventory` worksheet) into a fresh StockBay instance:

```powershell
python source/import_excel.py "path\to\Store_Inventory_Template.xlsx"
```

The importer reads the spreadsheet without modifying it, normalises item names and locations, records initial quantities as a starting stock-take count, and refuses to run if items already exist in `data/items.csv`.

---

Designed & built by [Yafa Studio](https://yafastudio.com)
