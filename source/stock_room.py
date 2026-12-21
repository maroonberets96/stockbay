"""
StockBay
===============

A small private app for the office store room (paper, cleaning materials, envelopes and the rest).
It replaces Store_Inventory_Template.xlsx: the stock list lives in data/items.csv and every movement
in data/movements.csv (see stock_store.py).

The window is a native Windows window (pywebview, on the Edge WebView2 engine that ships with
Windows 11) showing the page in ui/. That page talks to the Api class below; nothing is served
to the network and nothing is loaded from the internet.

  Stock       the stock list with levels, search, category and location filters; an item opens in a
              side panel with Take out, Add stock, Count, Edit and its history
  Low stock   items at or below their minimum, with a suggested order and a copyable reorder list
  Activity    every movement, who took what, and the most used items
  Stock-take  count the shelves (or print a count sheet first), set minimum levels, save in one go
  Export      the stock list, reorder list and activity log as an Excel workbook

Folder layout (the folder holding the .exe; when run from source, the folder above source/):
  StockBay.exe
  data/      items.csv, movements.csv, settings.json, error.log
  backups/   a copy of both CSVs each day they change (last 60 kept)
  source/    this file, stock_store.py, import_excel.py, ui/ and build_exe.bat
"""

import ctypes
import os
import socket
import subprocess
import sys
import threading
import traceback
from datetime import date, datetime

import webview

from stock_store import (
    COUNT, IN, ITEM_PREFIX, LISTS, OUT, Item, Move, StockStore, StoreError, export_xlsx, item_ref, parse_date, parse_qty,
    parse_time, suggested_order,
)

APP_TITLE = "StockBay"
SOURCE_DIR = os.path.dirname(os.path.abspath(__file__))


def app_dir():
    """The folder holding the .exe, or the folder above source/ when run as a script."""
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(SOURCE_DIR)


def ui_dir():
    return os.path.join(getattr(sys, "_MEIPASS", SOURCE_DIR), "ui")


BASE_DIR = app_dir()


def log_error(text):
    try:
        with open(os.path.join(BASE_DIR, "data", "error.log"), "a", encoding="utf-8") as f:
            f.write(f"--- {datetime.now():%Y-%m-%d %H:%M:%S}\n{text}\n")
    except OSError:
        pass


def item_json(i):
    return {
        "number": i.number,
        "ref": i.ref,
        "name": i.name,
        "category": i.category,
        "unit": i.unit,
        "location": i.location,
        "min": i.min_level,
        "pack_name": i.pack_name,
        "pack_size": i.pack_size,
        "notes": i.notes,
        "qty": i.qty,
        "status": i.status,
        "last_counted": i.last_counted.isoformat() if i.last_counted else "",
        "suggested": suggested_order(i),
    }


def move_json(m):
    return {
        "number": m.number,
        "date": m.day.isoformat() if m.day else "",
        "time": m.at.strftime("%H:%M") if m.at else "",
        "item": m.item,
        "item_name": m.item_name,
        "kind": m.kind,
        "qty": m.qty,
        "change": m.change,
        "after": m.after,
        "person": m.person,
        "notes": m.notes,
    }


def s(data, key):
    return str(data.get(key) or "").strip()


def item_from_form(data, existing):
    """The item to save from the form. Raises ValueError with a message for the form."""
    if not s(data, "name"):
        raise ValueError("Enter the item's name.")
    pack_name = s(data, "pack_name")
    pack_size = parse_qty(data.get("pack_size"), "number in each pack", allow_blank=True)
    if pack_name and not pack_size:
        raise ValueError(f"How many does each {pack_name.lower()} hold?")
    if pack_size and pack_size < 2:
        raise ValueError("A pack must hold 2 or more.")
    if pack_size and not pack_name:
        pack_name = "Pack"
    return (existing or Item()).copy(
        name=s(data, "name"), category=s(data, "category"), unit=s(data, "unit"), location=s(data, "location"),
        min_level=parse_qty(data.get("min"), "minimum level", allow_blank=True), notes=s(data, "notes"),
        pack_name=pack_name.title() if pack_name.islower() else pack_name, pack_size=pack_size,
    )


def pack_words(item, packs):
    """'2 cartons of 24' for the activity log."""
    name = item.pack_name.lower() or "pack"
    return f"{packs} {name}{'' if packs == 1 else 'es' if name.endswith(('x', 's', 'ch')) else 's'} of {item.pack_size}"


def when_from_form(data):
    """The date and time a movement happened: now, unless the form gives an earlier date."""
    now = datetime.now().replace(second=0, microsecond=0)
    day = parse_date(s(data, "date")) or now.date()
    if day > now.date():
        raise ValueError("The date is in the future.")
    at = parse_time(s(data, "time")) or (now.time() if day == now.date() else None)
    return day, at


class Api:
    """Everything the page can ask for. Each call returns plain JSON-able data; failures come back
    as {"ok": False, "error": "..."} so the page can show them."""

    def __init__(self, store):
        self._store = store
        self._lock = threading.Lock()
        self._window = None

    def _state(self, **extra):
        store = self._store
        return {
            "ok": True,
            "items": [item_json(i) for i in store.items],
            "moves": [move_json(m) for m in store.moves],
            "people": store.people(),
            **store.lists(),
            "prefix": ITEM_PREFIX,
            "theme": store.settings.get("theme", "system"),
            "today": date.today().isoformat(),
            **extra,
        }

    def _run(self, failed, fn):
        """Runs a change under the lock, turning errors into messages for the page."""
        with self._lock:
            try:
                return fn()
            except ValueError as e:
                return {"ok": False, "error": str(e)}
            except (OSError, StoreError) as e:
                log_error(traceback.format_exc())
                return {"ok": False, "error": f"{failed}: {e}"}

    def load(self):
        def go():
            self._store.load()
            return self._state()
        return self._run("Couldn't read the stock files", go)

    def save_item(self, data):
        def go():
            number = int(data.get("number") or 0)
            existing = self._store.get(number) if number else None
            if number and existing is None:
                return {"ok": False, "error": f"{item_ref(number)} isn't on the list any more. Reload and try again."}
            item = item_from_form(data, existing)
            if existing:
                saved = self._store.update_item(item)
            else:
                opening = parse_qty(data.get("opening"), "number in stock now", allow_blank=True)
                saved = self._store.add_item(item, opening)
            return self._state(saved=saved.number)
        return self._run("The item wasn't saved", go)

    def delete_item(self, number):
        def go():
            self._store.delete_item(int(number))
            return self._state()
        return self._run("The item wasn't deleted", go)

    def record(self, data):
        """In or Out for one or more items: {kind, lines: [{item, qty, packs, location}], person, notes, date}.
        packs: the quantity is in the item's packs (cartons), not single units. location: where a delivery
        was put away, when that's somewhere new."""
        def go():
            kind = s(data, "kind")
            if kind not in (IN, OUT):
                raise ValueError(f"Unknown movement '{kind}'.")
            day, at = when_from_form(data)
            person = s(data, "person")
            if kind == OUT and not person:
                raise ValueError("Who took it? Enter their name.")
            lines = [ln for ln in (data.get("lines") or []) if int(ln.get("item") or 0)]
            if not lines:
                raise ValueError("Choose an item.")
            moves, changes = [], {}
            for ln in lines:
                item = self._store.get(int(ln["item"]))
                if item is None:
                    raise ValueError("One of the items isn't on the list any more. Reload and try again.")
                qty = parse_qty(ln.get("qty"), f"quantity for {item.name}")
                if qty == 0:
                    raise ValueError(f"The quantity for {item.name} must be 1 or more.")
                change = {}
                notes = s(data, "notes")
                if ln.get("packs") and item.pack_size:
                    # this delivery's cartons may hold a different number: use it, and keep it for next time
                    size = parse_qty(ln.get("pack_size"), f"number in each {item.pack_name.lower()} of {item.name}",
                                     allow_blank=True) or item.pack_size
                    if size < 2:
                        raise ValueError(f"A {item.pack_name.lower()} of {item.name} must hold 2 or more.")
                    if size != item.pack_size:
                        change["pack_size"] = size
                    notes = "; ".join(filter(None, [pack_words(item.copy(pack_size=size), qty), notes]))
                    qty *= size
                if kind == IN and s(ln, "location"):
                    change["location"] = s(ln, "location")
                if change:
                    changes[item.number] = change
                moves.append(Move(day=day, at=at, item=item.number, kind=kind, qty=qty, person=person, notes=notes))
            added = self._store.record(moves, changes)
            return self._state(saved=[m.number for m in added])
        return self._run("The movement wasn't saved", go)

    def count(self, data):
        """One item counted from its panel: {item, qty, notes}."""
        def go():
            number = int(data.get("item") or 0)
            if self._store.get(number) is None:
                raise ValueError("That item isn't on the list any more.")
            qty = parse_qty(data.get("qty"), "number on the shelf")
            now = datetime.now()
            self._store.record([Move(day=now.date(), at=now.time().replace(second=0, microsecond=0), item=number,
                                     kind=COUNT, qty=qty, notes=s(data, "notes") or "Counted")])
            return self._state()
        return self._run("The count wasn't saved", go)

    def stock_take(self, rows):
        """[{item, counted, min}] from the stock-take page. Blank counted = not counted; min is saved as given."""
        def go():
            counts, levels = {}, {}
            for r in rows or []:
                number = int(r.get("item") or 0)
                item = self._store.get(number)
                if item is None:
                    continue
                counted = parse_qty(r.get("counted"), f"count for {item.name}", allow_blank=True)
                if counted is not None:
                    counts[number] = counted
                if "min" in r:
                    levels[number] = parse_qty(r.get("min"), f"minimum level for {item.name}", allow_blank=True)
            if not counts and all(levels.get(n) == self._store.get(n).min_level for n in levels):
                raise ValueError("Nothing to save: enter at least one count or change a minimum level.")
            self._store.stock_take(counts, levels)
            return self._state(counted=len(counts))
        return self._run("The stock-take wasn't saved", go)

    def list_action(self, data):
        """Locations, categories and units: {list, action: add | rename | remove, value, new, move_to}."""
        def go():
            key, action = s(data, "list"), s(data, "action")
            if key not in LISTS:
                raise ValueError(f"Unknown list '{key}'.")
            if action == "add":
                self._store.list_add(key, s(data, "value"))
            elif action == "rename":
                self._store.list_rename(key, s(data, "value"), s(data, "new"))
            elif action == "remove":
                self._store.list_remove(key, s(data, "value"), s(data, "move_to"))
            else:
                raise ValueError(f"Unknown action '{action}'.")
            return self._state()
        return self._run("The list wasn't saved", go)

    def delete_move(self, number):
        def go():
            self._store.delete_move(int(number))
            return self._state()
        return self._run("The entry wasn't deleted", go)

    def set_theme(self, theme):
        with self._lock:
            self._store.settings["theme"] = theme
            try:
                self._store.save_settings()
            except (OSError, StoreError):
                pass
        return True

    def copy_text(self, text):
        """Puts text on the clipboard (for the reorder list), when the page can't do it itself."""
        try:
            subprocess.run(["clip"], input=(text or "").encode("utf-16-le"), check=True,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            return True
        except (OSError, subprocess.CalledProcessError):
            return False

    def export(self):
        default = f"Stock Room {date.today():%Y-%m-%d}.xlsx"
        save_kind = getattr(getattr(webview, "FileDialog", None), "SAVE", None) or webview.SAVE_DIALOG
        try:
            chosen = self._window.create_file_dialog(save_kind, save_filename=default,
                                                     file_types=("Excel workbook (*.xlsx)",))
        except Exception as e:
            return {"ok": False, "error": f"Couldn't open the save dialog: {e}"}
        if not chosen:
            return {"ok": False, "cancelled": True}
        path = chosen if isinstance(chosen, str) else chosen[0]
        if not path.lower().endswith(".xlsx"):
            path += ".xlsx"
        try:
            export_xlsx(self._store.items, self._store.moves, path)
        except Exception as e:
            log_error(traceback.format_exc())
            return {"ok": False, "error": f"Export failed: {e}"}
        return {"ok": True, "path": path}

    def open_path(self, path):
        try:
            os.startfile(path)
            return True
        except OSError:
            return False

    def open_data_folder(self):
        return self.open_path(self._store.data_dir)


# --------------------------------------------------------------------------
# Start-up
# --------------------------------------------------------------------------

_instance_mutex = None


def already_running():
    global _instance_mutex
    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CreateMutexW.restype = ctypes.c_void_p
        _instance_mutex = kernel32.CreateMutexW(None, False, "Local\\StockBay")
        return ctypes.get_last_error() == 183  # ERROR_ALREADY_EXISTS
    except (AttributeError, OSError):
        return False


APP_PORT = 42017  # this app's own; pywebview's default (42001) is used by the IT Ticket Log


def free_port(preferred=APP_PORT):
    """The port for the page's local server: this app's own if nothing else has it, else any free one.
    Windows lets two programs share a port unless one asks for it exclusively, and with pywebview's
    default port this app would load whichever app's page was there first, so check exclusively.
    The same port each time also keeps the page's remembered theme and stock-take draft."""
    for port in (preferred, 0):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_EXCLUSIVEADDRUSE", socket.SO_REUSEADDR), 1)
            sock.bind(("127.0.0.1", port))
            return sock.getsockname()[1]
        except OSError:
            continue
        finally:
            sock.close()
    return None


def windows_uses_dark():
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as key:
            return winreg.QueryValueEx(key, "AppsUseLightTheme")[0] == 0
    except OSError:
        return False


def message_box(text, error=False):
    ctypes.windll.user32.MessageBoxW(None, text, APP_TITLE, 0x10 if error else 0x40)


def main():
    if already_running():
        message_box(f"{APP_TITLE} is already open. It may be behind another window.")
        return
    store = StockStore(BASE_DIR)
    api = Api(store)
    theme = store._load_settings().get("theme", "system")
    dark = theme == "dark" or (theme == "system" and windows_uses_dark())
    window = webview.create_window(
        APP_TITLE, os.path.join(ui_dir(), "index.html"), js_api=api,
        width=1400, height=880, min_size=(1100, 680), maximized=True, background_color="#000000" if dark else "#f5f5f7",
        text_select=True,
    )
    api._window = window
    try:
        webview.start(http_server=True, http_port=free_port(), private_mode=False,
                      storage_path=os.path.join(os.environ.get("LOCALAPPDATA", BASE_DIR), "StockBay"),
                      icon=os.path.join(ui_dir(), "icon.ico"))
    except Exception:
        log_error(traceback.format_exc())
        message_box("The app couldn't open its window. Microsoft Edge WebView2 may be missing.\n\n"
                    "Details are in data\\error.log.", error=True)


if __name__ == "__main__":
    main()
