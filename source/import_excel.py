"""
One-off import of the old Store_Inventory_Template.xlsx into data/items.csv and data/movements.csv.

The spreadsheet is only read, never changed. Each item gets the quantity the sheet had as a Count on
the sheet's "As of" date (11/03/2026), so the stock-take in the app shows what has changed since.
Names with obvious typos are corrected, locations get one spelling, and each item gets a category
(the sheet left them blank).

  python import_excel.py "<path to Store_Inventory_Template.xlsx>"

It refuses to run if the app already has items, so it can't import twice.
"""

import sys
from datetime import date, datetime

from openpyxl import load_workbook

from stock_room import BASE_DIR
from stock_store import COUNT, Item, Move, StockStore

AS_OF = date(2026, 3, 11)

# name as typed in the sheet (lower case) -> (name, category)
NAMES = {
    "franking machine labels": ("Franking Machine Labels", "Post & Mail"),
    "key tags": ("Key Tags", "Stationery"),
    "buble wraps": ("Bubble Wrap", "Post & Mail"),
    "signed for label (pos office)": ("Signed For Labels (Post Office)", "Post & Mail"),
    "hand towel": ("Hand Towels", "Cleaning"),
    "white board cleaner": ("Whiteboard Cleaner", "Stationery"),
    "domestos (bleachtoilet)": ("Domestos Toilet Bleach", "Cleaning"),
    "uk and org flags": ("UK and Organisation Flags", "Misc"),
    "thermal binder": ("Thermal Binders", "Stationery"),
    "small envlopes without window": ("Small Envelopes (No Window)", "Post & Mail"),
    "tissue box": ("Tissue Boxes", "Cleaning"),
    "a4 printing paper (white)": ("A4 Printing Paper (White)", "Paper"),
    "hand sanitizer gel": ("Hand Sanitiser Gel", "Cleaning"),
    "plastic cups": ("Plastic Cups", "Kitchen"),
    "coffee cups": ("Coffee Cups", "Kitchen"),
    "toilet roll": ("Toilet Rolls", "Cleaning"),
    "sanitary cleaner": ("Sanitary Cleaner", "Cleaning"),
    "a3 printing paper": ("A3 Printing Paper", "Paper"),
    "invoices box": ("Invoice Boxes", "Stationery"),
    "black folder (big)": ("Black Folders (Large)", "Stationery"),
    "black folder (small)": ("Black Folders (Small)", "Stationery"),
}

LOCATIONS = {
    "boiler room": "Boiler Room",
    "mens toilet": "Men's Toilet",
    "next to printer": "Next to Printer",
    "office cabinet (under franking machine)": "Office Cabinet (under franking machine)",
}


def main(path):
    store = StockStore(BASE_DIR)
    store.load()
    if store.items:
        sys.exit(f"The app already has {len(store.items)} items; not importing again.")
    ws = load_workbook(path, read_only=True, data_only=True)["Inventory"]
    rows = list(ws.iter_rows(min_row=2, values_only=True))
    items, moves = [], []
    for row in rows:
        name, unit, location, qty, min_level, notes = row[1], row[3], row[4], row[7], row[8], row[11]
        if not name:
            continue
        key = " ".join(str(name).split()).lower()
        clean, category = NAMES.get(key, (" ".join(str(name).split()), ""))
        loc = " ".join(str(location or "").split())
        loc = LOCATIONS.get(loc.lower(), loc)
        number = len(items) + 1
        items.append(Item(number=number, name=clean, category=category, unit=str(unit or ""), location=loc,
                          min_level=int(min_level) if isinstance(min_level, (int, float)) else None,
                          notes=str(notes or "")))
        if isinstance(qty, (int, float)):
            moves.append(Move(number=len(moves) + 1, day=AS_OF, item=number, item_name=clean, kind=COUNT,
                              qty=int(qty), notes="Imported from Store_Inventory_Template.xlsx"))
    # the sheet's own places first; the default "Office Cabinet" is the one under the franking machine
    known = {i.location for i in items if i.location}
    store.settings["locations"] = sorted(known | (set(store.settings["locations"]) - {"Office Cabinet"}),
                                         key=str.lower)
    store.save_settings()
    store._commit(items, moves)
    print(f"Imported {len(items)} items into {store.items_path} ({datetime.now():%H:%M}).")


if __name__ == "__main__":
    main(sys.argv[1])
