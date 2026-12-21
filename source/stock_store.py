"""
Stock storage for StockBay: two CSV files and a settings file.

data/items.csv      the stock list, one row per item: name, category, unit, where it's kept and the
                    minimum level (at or below it, the item is flagged for reordering). Item numbers
                    never change once given; the file holds them as references (ITM-0012).
                    "Qty In Stock" and "Last Counted" are written for reading in Excel only: the app
                    works them out from movements.csv, so change stock in the app, not here.
data/movements.csv  every stock movement, one row each, oldest first:
                      In     stock received (Qty = how many came in)
                      Out    stock taken (Qty = how many; Person = who took it)
                      Count  a stock-take (Qty = how many were on the shelf; it replaces the level)
                    "Change" and "Qty After" are worked out by the app, in date order.
data/settings.json  the category, location and unit lists (new ones typed into a form are added),
                    the theme, and the highest item and entry numbers given, so they are never reused
backups/            a copy of both CSVs taken before the first change of each day (last 60 kept)

Every save rewrites the whole file through a temporary file and a rename, so a crash mid-save can
never leave a half-written file. If a CSV changed on disk since it was read (edited in Excel, or synced
by OneDrive from another PC) it is read again first, so those changes aren't overwritten.
"""

import csv
import glob
import json
import os
import re
import shutil
import time
from dataclasses import dataclass, replace
from datetime import date, datetime, time as dtime, timedelta

ITEM_HEADERS = ["Item ID", "Item Name", "Category", "Unit", "Location", "Min Level", "Pack Name", "Pack Size",
                "Notes", "Qty In Stock", "Last Counted"]
MOVE_HEADERS = ["Entry No", "Date", "Time", "Item ID", "Item Name", "Type", "Qty", "Change", "Qty After",
                "Person", "Notes"]

IN, OUT, COUNT = "In", "Out", "Count"
TYPES = [IN, OUT, COUNT]

ITEM_PREFIX = "ITM-"

DEFAULT_CATEGORIES = ["Stationery", "Paper", "Printing & Toner", "Post & Mail", "Cleaning", "Kitchen",
                      "IT & Cables", "Furniture", "Misc"]
DEFAULT_LOCATIONS = ["Boiler Room", "Next to Printer", "Men's Toilet", "Office Cabinet", "Reception", "IT Room"]
DEFAULT_UNITS = ["Each", "Pack", "Box", "Ream", "Bottle", "Roll", "Cartridge"]

# the lists in settings.json, and the item field each one fills
LISTS = {"locations": "location", "categories": "category", "units": "unit"}
LIST_NOUN = {"locations": "location", "categories": "category", "units": "unit"}

BACKUPS_TO_KEEP = 60


class StoreError(Exception):
    """A problem worth showing to the user as it is."""


@dataclass
class Item:
    number: int = 0
    name: str = ""
    category: str = ""
    unit: str = ""
    location: str = ""
    min_level: int | None = None
    pack_name: str = ""          # what it's delivered in, e.g. "Carton"...
    pack_size: int | None = None  # ...and how many units that holds, e.g. 24
    notes: str = ""
    # worked out from the movements
    qty: int = 0
    last_counted: date | None = None

    @property
    def ref(self):
        return item_ref(self.number)

    @property
    def status(self):
        if self.qty <= 0:
            return "Out"
        if self.min_level is not None and self.qty <= self.min_level:
            return "Low"
        return "OK"

    def copy(self, **changes):
        return replace(self, **changes)


@dataclass
class Move:
    number: int = 0
    day: date | None = None
    at: dtime | None = None
    item: int = 0
    item_name: str = ""
    kind: str = OUT
    qty: int = 0
    person: str = ""
    notes: str = ""
    # worked out by replaying the item's movements in order
    change: int = 0
    after: int = 0

    def sort_key(self):
        return (self.day or date.min, self.at or dtime(0, 0), self.number)

    def copy(self, **changes):
        return replace(self, **changes)


# --------------------------------------------------------------------------
# Parsing and formatting
# --------------------------------------------------------------------------

def item_ref(number):
    return f"{ITEM_PREFIX}{number:04d}"


def parse_date(text):
    """yyyy-mm-dd (the file), or what people type: 22/9/2026, 22/09/26, 'today'.
    Returns None for blank; raises ValueError for nonsense."""
    t = (text or "").strip().lower()
    if not t:
        return None
    if t in ("today", "t"):
        return date.today()
    if t in ("yesterday", "y"):
        return date.today() - timedelta(days=1)
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d/%m/%y", "%d-%m-%Y", "%d-%m-%y", "%d.%m.%Y", "%d.%m.%y"):
        try:
            return datetime.strptime(t, fmt).date()
        except ValueError:
            pass
    raise ValueError(f"'{text}' isn't a date. Use dd/mm/yyyy.")


def parse_time(text):
    """09:45, 9:45, 0945, 'now'. Returns None for blank; raises ValueError for nonsense."""
    t = (text or "").strip().lower()
    if not t:
        return None
    if t in ("now", "n"):
        return datetime.now().time().replace(second=0, microsecond=0)
    m = re.fullmatch(r"(\d{1,2})[:.](\d{2})(?::\d{2})?", t) or re.fullmatch(r"(\d{1,2})(\d{2})", t)
    if m:
        h, mi = int(m.group(1)), int(m.group(2))
        if h < 24 and mi < 60:
            return dtime(h, mi)
    raise ValueError(f"'{text}' isn't a time. Use HH:MM, e.g. 09:45.")


def parse_qty(text, what="quantity", allow_blank=False):
    """A whole number of 0 or more. Blank gives None when allowed."""
    t = str(text if text is not None else "").strip()
    if not t:
        if allow_blank:
            return None
        raise ValueError(f"Enter the {what}.")
    try:
        n = float(t)
    except ValueError:
        raise ValueError(f"'{t}' isn't a number. Enter the {what} as a whole number.") from None
    if n != int(n) or n < 0:
        raise ValueError(f"The {what} must be a whole number, 0 or more.")
    return int(n)


def _safe(parse, text):
    try:
        return parse(text)
    except ValueError:
        return None


def _number(text):
    m = re.search(r"(\d+)\s*$", text or "")  # "ITM-0012", or a plain 12
    return int(m.group(1)) if m else 0


def _clean(text):
    return " ".join(str(text or "").split())


def _row_to_item(row):
    def g(key):
        return (row.get(key) or "").strip()
    return Item(number=_number(g("Item ID")), name=g("Item Name"), category=g("Category"), unit=g("Unit"),
                location=g("Location"), min_level=_safe(lambda t: parse_qty(t, allow_blank=True), g("Min Level")),
                pack_name=g("Pack Name"), pack_size=_safe(lambda t: parse_qty(t, allow_blank=True), g("Pack Size")) or None,
                notes=g("Notes"))


def _item_to_row(i):
    return [i.ref, i.name, i.category, i.unit, i.location, "" if i.min_level is None else i.min_level,
            i.pack_name, i.pack_size or "", i.notes, i.qty, i.last_counted.isoformat() if i.last_counted else ""]


def _row_to_move(row):
    def g(key):
        return (row.get(key) or "").strip()
    kind = g("Type").title()
    return Move(number=_number(g("Entry No")), day=_safe(parse_date, g("Date")), at=_safe(parse_time, g("Time")),
                item=_number(g("Item ID")), item_name=g("Item Name"), kind=kind if kind in TYPES else OUT,
                qty=_safe(parse_qty, g("Qty")) or 0, person=g("Person"), notes=g("Notes"))


def _move_to_row(m):
    return [m.number, m.day.isoformat() if m.day else "", m.at.strftime("%H:%M") if m.at else "",
            item_ref(m.item) if m.item else "", m.item_name, m.kind, m.qty, m.change, m.after, m.person, m.notes]


def replay(items, moves):
    """Works out each item's stock level and last count, and each movement's change and level after,
    by going through the movements in date order: In adds, Out takes away, Count sets the level."""
    levels = {i.number: 0 for i in items}
    counted = {}
    for m in sorted(moves, key=Move.sort_key):
        before = levels.get(m.item, 0)
        after = m.qty if m.kind == COUNT else before + m.qty if m.kind == IN else before - m.qty
        m.change, m.after = after - before, after
        levels[m.item] = after
        if m.kind == COUNT:
            counted[m.item] = m.day
    for i in items:
        i.qty = levels.get(i.number, 0)
        i.last_counted = counted.get(i.number)


# --------------------------------------------------------------------------
# The store
# --------------------------------------------------------------------------

class StockStore:
    def __init__(self, base_dir):
        self.data_dir = os.path.join(base_dir, "data")
        self.backup_dir = os.path.join(base_dir, "backups")
        self.items_path = os.path.join(self.data_dir, "items.csv")
        self.moves_path = os.path.join(self.data_dir, "movements.csv")
        self.settings_path = os.path.join(self.data_dir, "settings.json")
        os.makedirs(self.data_dir, exist_ok=True)
        self.items = []
        self.moves = []
        self.settings = {}
        self._stamps = None

    # ---- reading ----------------------------------------------------------
    def load(self):
        self.settings = self._load_settings()
        if not os.path.exists(self.settings_path):
            try:
                self.save_settings()
            except (OSError, StoreError):
                pass
        if not os.path.exists(self.items_path):
            self._write_csv(self.items_path, ITEM_HEADERS, [])
        if not os.path.exists(self.moves_path):
            self._write_csv(self.moves_path, MOVE_HEADERS, [])
        self.items = [_row_to_item(r) for r in self._read_csv(self.items_path, ("Item ID", "Item Name"))]
        self.moves = [_row_to_move(r) for r in self._read_csv(self.moves_path, ("Item ID", "Type", "Qty"))]
        self._stamps = self._file_stamps()
        # give any row without a number (e.g. typed in by hand in Excel) the next free one
        nxt = self.next_item_number()
        for i in self.items:
            if i.number <= 0:
                i.number, nxt = nxt, nxt + 1
        nxt = self.next_entry_number()
        for m in self.moves:
            if m.number <= 0:
                m.number, nxt = nxt, nxt + 1
        replay(self.items, self.moves)
        return self.items

    def _read_csv(self, path, needed):
        with open(path, newline="", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            missing = [h for h in needed if h not in (reader.fieldnames or [])]
            if missing:
                raise StoreError(f"{os.path.basename(path)} is missing the column(s): {', '.join(missing)}.\n\n{path}")
            return [r for r in reader if any((v or "").strip() for v in r.values() if isinstance(v, str))]

    def _load_settings(self):
        data = _read_json(self.settings_path)
        for key, default in (("categories", DEFAULT_CATEGORIES), ("locations", DEFAULT_LOCATIONS),
                             ("units", DEFAULT_UNITS)):
            if not isinstance(data.get(key), list) or not data[key]:
                data[key] = list(default)
        return data

    def lists(self):
        """The category, location and unit lists: the ones in settings plus any an item uses that isn't
        listed (e.g. typed into items.csv in Excel)."""
        out = {}
        for key, field in LISTS.items():
            values = list(self.settings[key])
            for i in self.items:
                v = getattr(i, field)
                if v and v.lower() not in (x.lower() for x in values):
                    values.append(v)
            out[key] = sorted(values, key=str.lower)
        return out

    def get(self, number):
        return next((i for i in self.items if i.number == number), None)

    def next_item_number(self):
        return max(max((i.number for i in self.items), default=0), int(self.settings.get("last_item") or 0)) + 1

    def next_entry_number(self):
        return max(max((m.number for m in self.moves), default=0), int(self.settings.get("last_entry") or 0)) + 1

    def people(self):
        """Everyone who has taken stock, for the name suggestions."""
        return sorted({m.person for m in self.moves if m.person}, key=str.lower)

    def _file_stamps(self):
        out = []
        for path in (self.items_path, self.moves_path):
            try:
                st = os.stat(path)
                out.append((st.st_mtime_ns, st.st_size))
            except OSError:
                out.append(None)
        return out

    def _reload_if_changed(self):
        if self._stamps is not None and self._file_stamps() != self._stamps:
            self.load()

    def _canon(self, value, known):
        """Spaces collapsed, and a value that only differs in capitals from one already known takes that
        spelling, so "boiler room" and "Boiler  Room" stay one place."""
        value = _clean(value)
        return next((k for k in known if k.lower() == value.lower()), value)

    def tidy(self, item):
        others = [i for i in self.items if i.number != item.number]
        return item.copy(name=_clean(item.name),
                         category=self._canon(item.category, self.settings["categories"]),
                         unit=self._canon(item.unit, self.settings["units"]),
                         location=self._canon(item.location, self.settings["locations"] +
                                              [i.location for i in others if i.location]))

    # ---- items ------------------------------------------------------------
    def add_item(self, item, opening_qty=None, when=None):
        """A new item. With an opening quantity, a Count is recorded so the level has a starting point."""
        self._reload_if_changed()
        item = self.tidy(item).copy(number=self.next_item_number())
        self._check_name(item)
        items = self.items + [item]
        moves = self.moves
        if opening_qty is not None:
            when = when or datetime.now()
            moves = moves + [Move(number=self.next_entry_number(), day=when.date(),
                                  at=when.time().replace(second=0, microsecond=0), item=item.number,
                                  item_name=item.name, kind=COUNT, qty=opening_qty, notes="Opening stock")]
        self._commit(items, moves)
        self._remember(item)
        return self.get(item.number)

    def update_item(self, item):
        self._reload_if_changed()
        if self.get(item.number) is None:
            raise StoreError(f"{item.ref} isn't in the stock list any more.")
        item = self.tidy(item)
        self._check_name(item)
        items = [item if i.number == item.number else i for i in self.items]
        # movements keep the item's name, so the activity log reads right in Excel
        moves = [m.copy(item_name=item.name) if m.item == item.number else m for m in self.moves]
        self._commit(items, moves)
        self._remember(item)
        return self.get(item.number)

    def delete_item(self, number):
        """Removes the item from the stock list. Its past movements stay in the activity log."""
        self._reload_if_changed()
        if self.get(number) is None:
            raise StoreError(f"{item_ref(number)} isn't in the stock list any more.")
        self.settings["last_item"] = self.next_item_number() - 1
        self.save_settings()
        self._commit([i for i in self.items if i.number != number], self.moves)

    def _check_name(self, item):
        if not item.name:
            raise ValueError("Enter the item's name.")
        same = [i for i in self.items if i.number != item.number and i.name.lower() == item.name.lower()
                and i.unit.lower() == item.unit.lower() and i.location.lower() == item.location.lower()]
        if same:
            raise ValueError(f"{same[0].name} ({same[0].unit or 'no unit'}, {same[0].location or 'no location'}) "
                             f"is already on the list as {same[0].ref}.")

    def _remember(self, item):
        changed = False
        for key, value in (("categories", item.category), ("locations", item.location), ("units", item.unit)):
            if value and value.lower() not in (v.lower() for v in self.settings[key]):
                self.settings[key] = self.settings[key] + [value]
                changed = True
        if changed:
            self.save_settings()

    # ---- movements --------------------------------------------------------
    def record(self, entries, changes=None):
        """Adds movements (Move objects without numbers) in one save. Raises ValueError, changing nothing,
        if any would take an item below zero at any point. changes ({item number: {field: value}}) updates
        items along with a delivery: where it was put away, or a new carton size."""
        self._reload_if_changed()
        items = [self.tidy(i.copy(**changes[i.number])) if changes and changes.get(i.number) else i
                 for i in self.items]
        nxt = self.next_entry_number()
        added = []
        for m in entries:
            item = self.get(m.item)
            if item is None:
                raise StoreError(f"{item_ref(m.item)} isn't in the stock list any more. Reload and try again.")
            added.append(m.copy(number=nxt, item_name=item.name, person=self._canon(m.person, self.people()),
                                notes=m.notes.strip()))
            nxt += 1
        moves = self.moves + added
        self._check_levels(moves, {m.item for m in added})
        self._commit(items, moves)
        for i in items:
            self._remember(i)
        return added

    # ---- the location, category and unit lists ---------------------------
    def _list_index(self, key, value):
        return next((n for n, v in enumerate(self.settings[key]) if v.lower() == value.lower()), None)

    def list_add(self, key, value):
        value = _clean(value)
        if not value:
            raise ValueError(f"Enter the {LIST_NOUN[key]}'s name.")
        if any(v.lower() == value.lower() for v in self.lists()[key]):
            raise ValueError(f"{value} is already on the list.")
        self.settings[key] = self.settings[key] + [value]
        self.save_settings()

    def list_rename(self, key, old, new):
        """Renames a list entry and every item that uses it. Renaming to an existing entry merges the two."""
        self._reload_if_changed()
        field, new = LISTS[key], _clean(new)
        if not new:
            raise ValueError(f"Enter the {LIST_NOUN[key]}'s new name.")
        existing = next((v for v in self.lists()[key] if v.lower() == new.lower() and v.lower() != old.lower()), None)
        new = existing or new
        items = [i.copy(**{field: new}) if getattr(i, field).lower() == old.lower() else i for i in self.items]
        values = [v for v in self.settings[key] if v.lower() != old.lower()]
        if not existing:
            at = self._list_index(key, old)
            values.insert(at if at is not None else len(values), new)
        self.settings[key] = values
        self.save_settings()
        self._commit(items, self.moves)

    def list_remove(self, key, value, move_to=""):
        """Takes an entry off the list. Items that use it move to move_to (or have it cleared, for a
        category or unit), so nothing is left pointing at an entry that isn't there."""
        self._reload_if_changed()
        field = LISTS[key]
        users = [i for i in self.items if getattr(i, field).lower() == value.lower()]
        move_to = _clean(move_to)
        if users and not move_to and key == "locations":
            raise ValueError(f"{len(users)} item{'s are' if len(users) != 1 else ' is'} kept in {value}. "
                             "Choose where to move them first.")
        self.settings[key] = [v for v in self.settings[key] if v.lower() != value.lower()]
        if move_to and self._list_index(key, move_to) is None:
            self.settings[key] = self.settings[key] + [move_to]
        self.save_settings()
        if users:
            self._commit([i.copy(**{field: move_to}) if i in users else i for i in self.items], self.moves)

    def delete_move(self, number):
        self._reload_if_changed()
        if not any(m.number == number for m in self.moves):
            raise StoreError(f"Entry {number} isn't in the log any more.")
        gone = next(m for m in self.moves if m.number == number)
        moves = [m for m in self.moves if m.number != number]
        if self.get(gone.item):
            try:
                self._check_levels(moves, {gone.item})
            except ValueError:
                raise ValueError("This entry can't be deleted: without it, later entries would take "
                                 f"{gone.item_name} below zero. Delete those first, or do a count.") from None
        self.settings["last_entry"] = self.next_entry_number() - 1
        self.save_settings()
        self._commit(self.items, moves)

    def _check_levels(self, moves, numbers):
        trial = [i.copy() for i in self.items if i.number in numbers]
        trial_moves = [m.copy() for m in moves if m.item in numbers]
        replay(trial, trial_moves)
        for m in sorted(trial_moves, key=Move.sort_key):
            if m.after < 0:
                item = next(i for i in trial if i.number == m.item)
                have = m.after - m.change
                past = m.day is not None and m.day < date.today()
                when = f"On {m.day:%d/%m/%Y} there {'was' if have == 1 else 'were'}" if past else \
                    f"There {'is' if have == 1 else 'are'}"
                raise ValueError(f"{when} only {have} of {item.name} in stock. "
                                 "If the shelf has more, do a count first.")

    def stock_take(self, counts, levels, when=None):
        """Counts ({item number: counted}) recorded as one Count each, and min levels
        ({item number: level or None}) updated, in one save."""
        self._reload_if_changed()
        when = when or datetime.now()
        at = when.time().replace(second=0, microsecond=0)
        items = [i.copy(min_level=levels[i.number]) if i.number in levels else i for i in self.items]
        nxt = self.next_entry_number()
        moves = list(self.moves)
        for number, counted in counts.items():
            item = self.get(number)
            if item is None:
                continue
            moves.append(Move(number=nxt, day=when.date(), at=at, item=number, item_name=item.name, kind=COUNT,
                              qty=counted, notes="Stock-take"))
            nxt += 1
        self._commit(items, moves)

    # ---- writing ----------------------------------------------------------
    def _commit(self, items, moves):
        replay(items, moves)
        self._backup_today()
        self._write_csv(self.moves_path, MOVE_HEADERS, [_move_to_row(m) for m in sorted(moves, key=Move.sort_key)])
        self._write_csv(self.items_path, ITEM_HEADERS, [_item_to_row(i) for i in sorted(items, key=lambda i: i.number)])
        self.items, self.moves = items, moves
        self._stamps = self._file_stamps()

    def save_settings(self):
        _atomic_write(self.settings_path, lambda f: json.dump(self.settings, f, indent=2), newline=None)

    def _write_csv(self, path, headers, rows):
        def write(f):
            w = csv.writer(f)
            w.writerow(headers)
            w.writerows(rows)
        _atomic_write(path, write, encoding="utf-8-sig")

    def _backup_today(self):
        try:
            os.makedirs(self.backup_dir, exist_ok=True)
            for path in (self.items_path, self.moves_path):
                if not os.path.exists(path):
                    continue
                stem = os.path.splitext(os.path.basename(path))[0]
                dest = os.path.join(self.backup_dir, f"{stem}_{date.today().isoformat()}.csv")
                if not os.path.exists(dest):
                    shutil.copy2(path, dest)
                old = sorted(glob.glob(os.path.join(self.backup_dir, f"{stem}_*.csv")))
                for p in old[:-BACKUPS_TO_KEEP]:
                    os.remove(p)
        except OSError:
            pass  # a missed backup must never stop stock being saved


def _read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _atomic_write(path, write, encoding="utf-8", newline=""):
    tmp = path + ".tmp"
    with open(tmp, "w", newline=newline, encoding=encoding) as f:
        write(f)
    # OneDrive or antivirus can hold the file for a moment while it syncs or scans it
    for attempt in range(10):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 9:
                raise StoreError(f"Couldn't save {os.path.basename(path)}: it's open in another program "
                                 "(Excel?). Close it and try again.")
            time.sleep(0.3)


# --------------------------------------------------------------------------
# Export
# --------------------------------------------------------------------------

def suggested_order(item):
    """Enough to bring a low item back up to twice its minimum."""
    if item.min_level is None:
        return None
    return max(item.min_level * 2 - item.qty, 1)


def export_xlsx(items, moves, path):
    """A fresh workbook: the stock list, the reorder list and the activity log, each as an Excel table."""
    from openpyxl import Workbook
    from openpyxl.styles import Font
    from openpyxl.worksheet.table import Table, TableStyleInfo

    def sheet(ws, name, headers, rows, widths, date_cols=()):
        ws.append(headers)
        for r in rows:
            ws.append(r)
        for i, w in enumerate(widths, start=1):
            ws.column_dimensions[ws.cell(1, i).column_letter].width = w
        for row in ws.iter_rows(min_row=2):
            for c in date_cols:
                row[c].number_format = "dd/mm/yyyy"
            for c in row:
                if isinstance(c.value, str) and c.value.startswith("="):
                    c.data_type = "s"
        ws.row_dimensions[1].font = Font(bold=True)
        if rows:
            last = ws.cell(1, len(headers)).column_letter
            table = Table(displayName=name, ref=f"A1:{last}{len(rows) + 1}")
            table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
            ws.add_table(table)
        ws.freeze_panes = "A2"

    items = sorted(items, key=lambda i: (i.category.lower(), i.name.lower()))
    wb = Workbook()
    ws = wb.active
    ws.title = "Stock"
    sheet(ws, "Stock", ["Item ID", "Item", "Category", "Unit", "Location", "In Stock", "Min Level", "Status",
                        "Last Counted", "Comes In", "Notes"],
          [[i.ref, i.name, i.category, i.unit, i.location, i.qty, i.min_level, i.status, i.last_counted,
            f"{i.pack_name} of {i.pack_size}" if i.pack_size else None, i.notes or None] for i in items],
          [11, 34, 18, 10, 24, 10, 11, 9, 14, 16, 30], date_cols=(8,))
    low = [i for i in items if i.status != "OK"]
    sheet(wb.create_sheet("Reorder"), "Reorder",
          ["Item ID", "Item", "Unit", "Location", "In Stock", "Min Level", "Suggested Order"],
          [[i.ref, i.name, i.unit, i.location, i.qty, i.min_level, suggested_order(i)] for i in low],
          [11, 34, 10, 24, 10, 11, 16])
    sheet(wb.create_sheet("Activity"), "Activity",
          ["Entry No", "Date", "Time", "Item ID", "Item", "Type", "Qty", "Change", "Qty After", "Person", "Notes"],
          [[m.number, m.day, m.at.strftime("%H:%M") if m.at else None, item_ref(m.item), m.item_name, m.kind,
            m.qty, m.change, m.after, m.person or None, m.notes or None]
           for m in sorted(moves, key=Move.sort_key, reverse=True)],
          [10, 13, 8, 11, 34, 9, 7, 9, 10, 22, 34], date_cols=(1,))
    wb.save(path)
