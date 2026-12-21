"use strict";
/* StockBay — the page. Data comes from, and goes back to, the Python Api in stock_room.py
   (window.pywebview.api). Everything here is plain JS with no libraries. */

const IN = "In", OUT = "Out", COUNT = "Count";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const COLOURS = ["#e8702a", "#3b82f6", "#10b981", "#8b5cf6", "#ec4899", "#14b8a6", "#f59e0b", "#6366f1",
                 "#ef4444", "#84cc16", "#06b6d4", "#a855f7"];
const STATUS_ORDER = { Out: 0, Low: 1, OK: 2 };
const USAGE_DAYS = 90;   // how far back "runs out in" looks

const S = {
  items: [], moves: [], people: [], categories: [], locations: [], units: [],
  page: "stock", view: "all", q: "", category: "", location: "",
  layout: pref("layout", "cards"), selected: null,
  act: { kind: "", period: "30d", q: "" },
  take: loadDraft(),
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = () => window.pywebview.api;

const svg = (body, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICON = {
  plus: svg('<path d="M12 5v14M5 12h14"/>', 2.2),
  minus: svg('<path d="M5 12h14"/>', 2.2),
  out: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  in: svg('<path d="M12 5v14M19 12l-7 7-7-7"/>'),
  count: svg('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  x: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  pin: svg('<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>'),
  box: svg('<path d="M21 8 12 3 3 8v8l9 5 9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
  alert: svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>'),
  ok: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
  copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
  print: svg('<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>'),
  grid: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  list: svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  chart: svg('<path d="M3 3v18h18"/><path d="M7 15v2M11 11v6M15 7v10M19 12v5"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  excel: svg('<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2Z"/><path d="m9 12 6 6M15 12l-6 6"/>'),
  inbox: svg('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"/>', 1.6),
};
const KIND_ICON = { [IN]: ICON.in, [OUT]: ICON.out, [COUNT]: ICON.count };
const KIND_LABEL = { [IN]: "Received", [OUT]: "Taken", [COUNT]: "Counted" };

/* ---------------------------------------------------------------- small helpers */

function pref(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; } }
function setPref(key, value) { try { localStorage.setItem(key, value); } catch (e) {} }
function loadDraft() {
  try { const d = JSON.parse(localStorage.getItem("take-draft") || "null"); if (d && d.counted && d.min) return d; } catch (e) {}
  return { counted: {}, min: {} };
}
function saveDraft() { setPref("take-draft", JSON.stringify(S.take)); }

function toDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function today() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function isoOf(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function daysBetween(a, b) { return Math.round((b - a) / 86400000); }
function fmtDate(iso, withYear) {
  const d = toDate(iso);
  if (!d) return "";
  const y = withYear || d.getFullYear() !== today().getFullYear() ? ` ${d.getFullYear()}` : "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${y}`;
}
function fmtDay(iso) {
  const d = toDate(iso);
  if (!d) return "—";
  const n = daysBetween(d, today());
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n > 1 && n < 7) return DAYS[d.getDay()];
  return fmtDate(iso);
}
function ago(iso) {
  const n = daysBetween(toDate(iso), today());
  if (n <= 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 30) return `${n} days ago`;
  const mo = Math.round(n / 30);
  return mo < 12 ? `${mo} month${mo > 1 ? "s" : ""} ago` : `${(n / 365).toFixed(1)} years ago`;
}
function plural(n, word, many = `${word}s`) { return `${n} ${n === 1 ? word : many}`; }
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
function hashColour(text) {
  let h = 0;
  for (const c of String(text).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLOURS[h % COLOURS.length];
}
function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
function avatar(name, cls = "") { return `<span class="avatar ${cls}" style="--av:${hashColour(name)}">${esc(initials(name))}</span>`; }
// each category keeps its own colour: its place in the settings list, so no two clash
function catColour(cat) {
  const i = S.categories.findIndex((c) => c.toLowerCase() === String(cat).toLowerCase());
  return i < 0 ? hashColour(cat) : COLOURS[i % COLOURS.length];
}
function catTag(cat) { return cat ? `<span class="cat" style="--c:${catColour(cat)}">${esc(cat)}</span>` : `<span class="cat">No category</span>`; }
function pill(status) { return `<span class="pill s-${status}">${status === "OK" ? "In stock" : status === "Low" ? "Low" : "Out"}</span>`; }
function kindPill(kind) { return `<span class="pill k-${kind}">${KIND_LABEL[kind]}</span>`; }

// "Box" -> "boxes", "Each" -> "" (just the number reads right)
function unitWord(unit, n) {
  const u = String(unit || "").trim().toLowerCase();
  if (!u || u === "each") return n === 1 ? "item" : "items";
  if (n === 1) return u;
  return /(x|s|ch|sh)$/.test(u) ? `${u}es` : `${u}s`;
}
function qtyText(n, unit) { return `${n} ${unitWord(unit, n)}`; }
function packWord(i, n) { const w = (i.pack_name || "pack").toLowerCase(); return n === 1 ? w : /(x|s|ch)$/.test(w) ? `${w}es` : `${w}s`; }
// "Carton of 24 boxes", or the unit when it isn't delivered in packs
function packText(i) { return i.pack_size ? `${i.pack_name || "Pack"} of ${qtyText(i.pack_size, i.unit)}` : (i.unit ? `Single ${i.unit.toLowerCase()}s` : "—"); }
// the suggested order, rounded up to whole cartons when the item comes in them
function orderText(i) {
  if (!i.pack_size) return qtyText(i.suggested, i.unit);
  const packs = Math.ceil(i.suggested / i.pack_size);
  return `${packs} ${packWord(i, packs)} (${qtyText(packs * i.pack_size, i.unit)})`;
}
function signed(n) { return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0"; }
function chg(n) { return `<span class="chg ${n > 0 ? "up" : n < 0 ? "down" : "zero"}">${signed(n)}</span>`; }

/* ---------------------------------------------------------------- data */

const byNo = (n) => S.items.find((i) => i.number === n);

// the label an item is picked by: its name, plus unit and place when two items share a name
function itemLabel(i) {
  const twins = S.items.filter((x) => x.name.toLowerCase() === i.name.toLowerCase());
  return twins.length > 1 ? `${i.name} (${[i.unit, i.location].filter(Boolean).join(", ")})` : i.name;
}
function itemByLabel(text) {
  const t = String(text || "").trim().toLowerCase();
  return S.items.find((i) => itemLabel(i).toLowerCase() === t) || S.items.find((i) => i.ref.toLowerCase() === t);
}

function movesFor(n) {
  return S.moves.filter((m) => m.item === n).sort(moveDesc);
}
function moveDesc(a, b) { return `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`) || b.number - a.number; }

function usedSince(n, days) {
  const from = isoOf(addDays(today(), -days + 1));
  return S.moves.reduce((sum, m) => sum + (m.item === n && m.kind === OUT && m.date >= from ? m.qty : 0), 0);
}
function lastUsed(n) {
  return S.moves.filter((m) => m.item === n && m.kind === OUT).reduce((best, m) => (m.date > best ? m.date : best), "");
}
// weeks until the item runs out at its recent rate of use, or null when it isn't being used
function weeksLeft(i) {
  const used = usedSince(i.number, USAGE_DAYS);
  if (!used || i.qty <= 0) return null;
  return i.qty / (used / (USAGE_DAYS / 7));
}
function weeksText(w) {
  if (w === null) return "";
  if (w < 1) return "under a week left";
  if (w < 9) return `~${Math.round(w)} week${Math.round(w) === 1 ? "" : "s"} left`;
  if (w < 52) return `~${Math.round(w / 4.3)} months left`;
  return "over a year left";
}
// the meter: full scale is three times the minimum (or the stock, if more); the tick marks the minimum
function meter(i) {
  const scale = Math.max(i.qty, (i.min || 0) * 3, 1);
  const pct = Math.max(i.qty > 0 ? 3 : 0, Math.min(100, (100 * i.qty) / scale));
  const tick = i.min ? `<u style="left:${((100 * i.min) / scale).toFixed(1)}%" title="Minimum: ${i.min}"></u>` : "";
  return `<div class="meter s-${i.status}"><i style="width:${pct.toFixed(1)}%"></i>${tick}</div>`;
}

function periodStart(name) {
  const t = today();
  switch (name) {
    case "7d": return addDays(t, -6);
    case "30d": return addDays(t, -29);
    case "90d": return addDays(t, -89);
    case "month": return new Date(t.getFullYear(), t.getMonth(), 1);
    case "year": return new Date(t.getFullYear(), 0, 1);
    default: return null;
  }
}

function applyState(state) {
  S.items = state.items;
  S.moves = state.moves;
  S.people = state.people;
  S.categories = state.categories;
  S.locations = state.locations;
  S.units = state.units;
  const low = S.items.filter((i) => i.status !== "OK");
  $("#nav-all").textContent = S.items.length || "";
  const navLow = $("#nav-low");
  navLow.textContent = low.length || "";
  navLow.className = `count${low.length ? " alert" : ""}${low.some((i) => i.status === "Out") ? " red" : ""}`;
  const drafted = Object.keys(S.take.counted).length;
  $("#nav-take").textContent = drafted ? `${drafted} counted` : "";
  $("#meta").innerHTML = `${plural(S.items.length, "item")} · ${plural(S.moves.length, "entry", "entries")}<br>Saved in data\\items.csv`;
  if (S.selected && !byNo(S.selected)) { S.selected = null; closeDrawer(); }
}

function refresh() {
  if (S.page === "stock") renderStock();
  if (S.page === "activity") renderActivity();
  if (S.page === "take") renderTake();
  if (S.page === "lists") renderLists();
  if (drawerOpen() && S.selected) openDrawer(S.selected);
}

/* ---------------------------------------------------------------- stock page */

function buildStockPage() {
  $("#page-stock").innerHTML = `<div class="page-inner">
    <div class="page-head">
      <div>
        <div class="eyebrow" id="greet-date"></div>
        <h1 id="stock-title">Stock Room</h1>
        <div class="sub" id="stock-sub"></div>
      </div>
      <div class="actions">
        <button class="btn ghost" id="b-new">${ICON.plus} New item <span class="kbd">N</span></button>
        <button class="btn" id="b-in">${ICON.in} Add stock <span class="kbd">R</span></button>
        <button class="btn primary lg" id="b-out">${ICON.out} Take out <span class="kbd">T</span></button>
      </div>
    </div>
    <div class="kpis" id="kpis"></div>
    <div class="toolbar">
      <div class="chips" id="chips"></div>
      <select class="select" id="f-category"></select>
      <select class="select" id="f-location"></select>
      <div class="search">${ICON.search}<input class="input" id="f-search" placeholder="Search items…" autocomplete="off" spellcheck="false"><span class="kbd">/</span></div>
      <div class="seg icons" id="layout">
        <button data-l="cards" title="Cards">${ICON.grid}</button><button data-l="table" title="Table">${ICON.list}</button>
      </div>
    </div>
    <div id="banner"></div>
    <div id="stock-body"></div>
  </div>`;

  $("#b-new").onclick = () => openItemForm();
  $("#b-in").onclick = () => openMoveForm(IN);
  $("#b-out").onclick = () => openMoveForm(OUT);
  $("#f-category").onchange = (e) => { S.category = e.target.value; renderStock(); };
  $("#f-location").onchange = (e) => { S.location = e.target.value; renderStock(); };
  $("#f-search").oninput = (e) => { S.q = e.target.value; renderStock(); };
  $("#f-search").onkeydown = (e) => {
    if (e.key === "Escape" && S.q) { e.stopPropagation(); clearSearch(); }
    // a scanned shelf label (or a typed item number) opens that item
    if (e.key === "Enter") {
      const i = S.items.find((x) => x.ref.toLowerCase() === S.q.trim().toLowerCase());
      if (i) { clearSearch(); $("#f-search").blur(); openDrawer(i.number); }
    }
  };
  $$("#layout button").forEach((b) => b.onclick = () => { S.layout = b.dataset.l; setPref("layout", S.layout); renderStock(); });
  $("#stock-body").onclick = (e) => {
    const take = e.target.closest("[data-take]");
    if (take) { e.stopPropagation(); openMoveForm(OUT, Number(take.dataset.take)); return; }
    const el = e.target.closest("[data-n]");
    if (el) openDrawer(Number(el.dataset.n));
  };
}

function clearSearch() { S.q = ""; $("#f-search").value = ""; renderStock(); }

function stockList() {
  const words = S.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = S.items.filter((i) => {
    if (S.view === "low" && i.status === "OK") return false;
    if (S.view === "out" && i.status !== "Out") return false;
    if (S.view === "nomin" && i.min !== null) return false;
    if (S.category && i.category !== S.category) return false;
    if (S.location && i.location !== S.location) return false;
    if (!words.length) return true;
    const hay = `${i.ref} ${i.name} ${i.category} ${i.location} ${i.unit} ${i.notes}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const byName = (a, b) => a.name.localeCompare(b.name);
  const ratio = (i) => (i.min ? i.qty / i.min : i.qty ? 99 : 0);
  const byLevel = (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || ratio(a) - ratio(b) || byName(a, b);
  // A to Z, except the low stock views, which put the emptiest first
  return list.sort(S.view === "low" || S.view === "out" ? byLevel : byName);
}

function renderStock() {
  const now = today();
  const low = S.items.filter((i) => i.status === "Low"), out = S.items.filter((i) => i.status === "Out");
  $("#greet-date").textContent = `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`;
  $("#stock-title").textContent = S.view === "low" ? "Low stock" : `${greeting()}`;
  $("#stock-sub").innerHTML = S.view === "low"
    ? (low.length + out.length ? `<b>${plural(low.length + out.length, "item")}</b> at or below the minimum level.` : "Nothing needs reordering.")
    : `<b>${plural(S.items.length, "item")}</b> in the stock room${low.length + out.length ? ` · <b>${low.length + out.length}</b> need reordering` : " · all stocked up"}.`;

  renderKpis(low, out);

  const counts = { all: S.items.length, low: low.length + out.length, out: out.length, nomin: S.items.filter((i) => i.min === null).length };
  const chips = [["all", "All"], ["low", "Low stock"], ["out", "Out of stock"], ["nomin", "No minimum"]];
  $("#chips").innerHTML = chips.filter(([k]) => k === "all" || counts[k] || S.view === k).map(([k, label]) =>
    `<button class="chip ${S.view === k ? "on" : ""}" data-v="${k}">${label} <span class="n">${counts[k]}</span></button>`).join("");
  $$("#chips .chip").forEach((c) => c.onclick = () => { S.view = c.dataset.v; markNav(); renderStock(); });

  fillSelect($("#f-category"), "All categories", [...new Set(S.items.map((i) => i.category).filter(Boolean))].sort(), S.category);
  fillSelect($("#f-location"), "All locations", [...new Set(S.items.map((i) => i.location).filter(Boolean))].sort(), S.location);
  $$("#layout button").forEach((b) => b.classList.toggle("on", b.dataset.l === S.layout));

  const reorder = [...low, ...out];
  $("#banner").innerHTML = S.view === "low" && reorder.length ? `
    <div class="banner">
      <div class="banner-icon">${ICON.alert}</div>
      <div><h3>${plural(reorder.length, "item")} to reorder</h3>
        <p>Suggested amounts bring each item back up to twice its minimum.</p></div>
      <div class="actions">
        <button class="btn sm" id="b-copy">${ICON.copy} Copy reorder list</button>
        <button class="btn sm" id="b-export2">${ICON.excel} Export</button>
      </div>
    </div>` : "";
  if ($("#b-copy")) $("#b-copy").onclick = copyReorder;
  if ($("#b-export2")) $("#b-export2").onclick = exportAll;

  const list = stockList();
  const body = $("#stock-body");
  if (!S.items.length) {
    body.innerHTML = `<div class="panel empty">${ICON.inbox}<h3>No items yet</h3><div>Add the first item to start tracking stock.</div>
      <div style="margin-top:16px"><button class="btn primary" onclick="openItemForm()">${ICON.plus} New item</button></div></div>`;
    return;
  }
  if (!list.length) {
    body.innerHTML = `<div class="panel empty">${S.view === "low" ? ICON.ok : ICON.search}
      <h3>${S.view === "low" ? "Everything's stocked up" : "Nothing matches"}</h3>
      <div>${S.view === "low" ? "No item is at or below its minimum level." : `<button class="link" id="b-clear">Clear the filters</button>`}</div></div>`;
    if ($("#b-clear")) $("#b-clear").onclick = () => { S.q = ""; S.category = ""; S.location = ""; S.view = "all"; $("#f-search").value = ""; markNav(); renderStock(); };
    return;
  }
  body.innerHTML = S.layout === "table" ? stockTable(list) : `<div class="cards">${list.map(itemCard).join("")}</div>`;
}

function fillSelect(sel, allLabel, values, current) {
  sel.innerHTML = `<option value="">${esc(allLabel)}</option>` + values.map((v) => `<option ${v === current ? "selected" : ""}>${esc(v)}</option>`).join("");
}

function renderKpis(low, out) {
  const t = today();
  const monthStart = isoOf(new Date(t.getFullYear(), t.getMonth(), 1));
  const lastStart = isoOf(new Date(t.getFullYear(), t.getMonth() - 1, 1));
  const lastSameDay = isoOf(new Date(t.getFullYear(), t.getMonth() - 1, Math.min(t.getDate(), 28)));
  const taken = S.moves.filter((m) => m.kind === OUT && m.date >= monthStart);
  const takenLast = S.moves.filter((m) => m.kind === OUT && m.date >= lastStart && m.date <= lastSameDay)
    .reduce((s, m) => s + m.qty, 0);
  const takenQty = taken.reduce((s, m) => s + m.qty, 0);
  const people = new Set(taken.map((m) => m.person)).size;
  const counts = S.moves.filter((m) => m.kind === COUNT).map((m) => m.date).sort();
  const lastCount = counts[counts.length - 1] || "";
  const stale = S.items.filter((i) => !i.last_counted || daysBetween(toDate(i.last_counted), t) > 90).length;
  const cats = new Set(S.items.map((i) => i.category).filter(Boolean)).size;

  $("#kpis").innerHTML = `
    <div class="kpi">
      <div class="kpi-label"><span class="kpi-icon blue">${ICON.box}</span>Items</div>
      <div class="kpi-value">${S.items.length}</div>
      <div class="kpi-foot">${plural(cats, "category", "categories")} · ${new Set(S.items.map((i) => i.location).filter(Boolean)).size} locations</div>
    </div>
    <button class="kpi ${S.view === "low" ? "on" : ""}" data-go="low">
      <div class="kpi-label"><span class="kpi-icon ${out.length ? "red" : "orange"}">${ICON.alert}</span>Need reordering</div>
      <div class="kpi-value">${low.length + out.length}</div>
      <div class="kpi-foot">${out.length ? `${out.length} out of stock` : low.length ? "None out of stock" : "All above minimum"}</div>
    </button>
    <button class="kpi" data-go="activity">
      <div class="kpi-label"><span class="kpi-icon orange">${ICON.out}</span>Taken this month</div>
      <div class="kpi-value">${takenQty}</div>
      <div class="kpi-foot">${taken.length ? `${plural(taken.length, "time")} by ${plural(people, "person", "people")}` : "Nothing taken yet"}${takenLast ? ` · <span title="Taken by this day last month">${takenLast} last month</span>` : ""}</div>
    </button>
    <button class="kpi" data-go="take">
      <div class="kpi-label"><span class="kpi-icon green">${ICON.count}</span>Last count</div>
      <div class="kpi-value">${lastCount ? esc(fmtDate(lastCount)) : "Never"}</div>
      <div class="kpi-foot">${lastCount ? `${ago(lastCount)} · ` : ""}${stale ? `${plural(stale, "item")} not counted in 90 days` : "Every item counted recently"}</div>
    </button>`;
  $$("#kpis [data-go]").forEach((b) => b.onclick = () => {
    const go = b.dataset.go;
    if (go === "low") { S.view = S.view === "low" ? "all" : "low"; markNav(); renderStock(); }
    else showPage(go);
  });
}

function itemCard(i, idx) {
  const w = weeksLeft(i);
  const soon = w !== null && w < 4 && i.status === "OK";
  return `<button class="card-item ${S.selected === i.number ? "sel" : ""}" data-n="${i.number}" style="animation-delay:${Math.min(idx * 18, 400)}ms">
    <div class="ci-top">${catTag(i.category)}${pill(i.status)}</div>
    <div class="ci-name">${esc(i.name)}</div>
    <div class="ci-loc">${ICON.pin}${esc(i.location || "No location")}</div>
    <div class="ci-qty"><b>${i.qty}</b><span>${esc(unitWord(i.unit, i.qty))}</span></div>
    ${meter(i)}
    <div class="ci-foot"><span>${i.min !== null ? `Min ${i.min}` : "No minimum set"}</span>
      <span class="${soon ? "warn" : ""}">${esc(weeksText(w))}</span></div>
    ${i.qty > 0 ? `<span class="ci-take" data-take="${i.number}" role="button" title="Take out">${ICON.minus} Take</span>` : ""}
  </button>`;
}

function stockTable(list) {
  return `<div class="panel"><table class="grid">
    <thead><tr><th>Item</th><th>Category</th><th>Location</th><th>In stock</th><th class="r">Min</th><th>Status</th><th>Last taken</th></tr></thead>
    <tbody>${list.map((i) => {
      const lu = lastUsed(i.number);
      return `<tr class="click ${S.selected === i.number ? "sel" : ""}" data-n="${i.number}">
        <td><div class="t-name">${esc(i.name)}</div><div class="t-sub">${esc(i.ref)}${i.unit ? ` · ${esc(i.unit)}` : ""}</div></td>
        <td>${catTag(i.category)}</td>
        <td class="t-dim">${esc(i.location || "—")}</td>
        <td><div class="t-qty"><b>${i.qty}</b>${meter(i)}</div></td>
        <td class="r num t-dim">${i.min ?? "—"}</td>
        <td>${pill(i.status)}</td>
        <td class="t-dim">${lu ? esc(fmtDay(lu)) : "—"}</td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}

function reorderText() {
  const list = S.items.filter((i) => i.status !== "OK").sort((a, b) => a.name.localeCompare(b.name));
  const lines = list.map((i) => {
    const order = i.suggested ? ` — order ${orderText(i)}` : "";
    return `• ${i.name}: ${qtyText(i.qty, i.unit)} left${i.min !== null ? ` (min ${i.min})` : ""}${order}`;
  });
  return `Stock room reorder list — ${fmtDate(isoOf(today()), true)}\n\n${lines.join("\n")}`;
}

async function copyReorder() {
  const text = reorderText();
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { ok = await api().copy_text(text); }
  toast(ok ? "Reorder list copied, ready to paste into an email" : "Couldn't copy the list", { err: !ok });
}

/* ---------------------------------------------------------------- item drawer */

function openDrawer(n) {
  const i = byNo(n);
  if (!i) return;
  S.selected = n;
  $$("[data-n].sel").forEach((el) => el.classList.remove("sel"));
  $$(`#stock-body [data-n="${n}"]`).forEach((el) => el.classList.add("sel"));
  const hist = movesFor(n);
  const w = weeksLeft(i);
  const used30 = usedSince(n, 30);
  const takers = new Map();
  for (const m of hist) if (m.kind === OUT && m.person && m.date >= isoOf(addDays(today(), -364))) takers.set(m.person, (takers.get(m.person) || 0) + m.qty);
  const top = [...takers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const scale = Math.max(i.qty, (i.min || 0) * 3, 1);

  const d = $("#drawer");
  d.innerHTML = `
    <div class="drawer-head">
      <span class="ref">${esc(i.ref)}</span>
      <button class="icon-btn" id="d-edit" title="Edit (E)">${ICON.edit}</button>
      <button class="icon-btn" id="d-close" title="Close (Esc)">${ICON.x}</button>
    </div>
    <div class="drawer-body">
      <div class="drawer-title">${esc(i.name)}</div>
      <div class="drawer-sub">${catTag(i.category)}<span class="ci-loc" style="margin:0">${ICON.pin}${esc(i.location || "No location")}</span></div>
      <div class="qty-hero">
        <div class="qh-row"><b>${i.qty}</b><span>${esc(unitWord(i.unit, i.qty))} in stock</span>${pill(i.status)}</div>
        ${meter(i)}
        <div class="qh-scale"><span>0</span><span>${i.min !== null ? `Minimum ${i.min}` : "No minimum set"}</span><span>${scale}</span></div>
      </div>
      <div class="quick">
        <button class="btn primary" id="d-out" ${i.qty > 0 ? "" : "disabled"}>${ICON.out} Take out</button>
        <button class="btn" id="d-in">${ICON.in} Add stock</button>
        <button class="btn" id="d-count">${ICON.count} Count</button>
      </div>
      <dl class="facts">
        <div class="fact"><dt>Used in the last 30 days</dt><dd>${used30 ? qtyText(used30, i.unit) : "None"}</dd></div>
        <div class="fact"><dt>At this rate</dt><dd>${w === null ? "—" : esc(weeksText(w).replace(/^~/, "About "))}</dd></div>
        <div class="fact" title="${i.last_counted ? esc(ago(i.last_counted)) : ""}"><dt>Last counted</dt><dd>${i.last_counted ? esc(fmtDate(i.last_counted, true)) : "Never"}</dd></div>
        <div class="fact"><dt>${i.status === "OK" ? "Delivered in" : "Suggested order"}</dt><dd>${i.status === "OK" ? esc(packText(i)) : i.suggested ? esc(orderText(i)) : "Set a minimum first"}</dd></div>
      </dl>
      ${i.notes ? `<div class="section-label">Notes</div><div class="prose">${esc(i.notes)}</div>` : ""}
      ${top.length ? `<div class="section-label">Who uses it · last 12 months</div>
        <div class="users">${top.map(([p, q]) => `<span class="user-chip">${avatar(p)}${esc(p)} <span class="n">${q}</span></span>`).join("")}</div>` : ""}
      <div class="section-label">History</div>
      ${hist.length ? `<ul class="history">${hist.slice(0, 25).map(historyRow).join("")}</ul>
        ${hist.length > 25 ? `<div class="muted-note">${hist.length - 25} older entries are on the Activity page.</div>` : ""}`
        : `<div class="muted-note">Nothing recorded yet.</div>`}
    </div>
    <div class="drawer-foot">
      <button class="btn danger" id="d-delete">Delete item</button>
      <button class="btn" id="d-edit2">${ICON.edit} Edit item</button>
    </div>`;

  $("#d-close").onclick = closeDrawer;
  $("#d-edit").onclick = $("#d-edit2").onclick = () => openItemForm(i);
  $("#d-out").onclick = () => openMoveForm(OUT, n);
  $("#d-in").onclick = () => openMoveForm(IN, n);
  $("#d-count").onclick = () => openCountForm(i);
  $("#d-delete").onclick = (e) => armed(e.currentTarget, `Click again to delete ${i.name}`, async () => {
    const res = await call(() => api().delete_item(n));
    if (!res) return;
    closeDrawer();
    toast(`${i.name} deleted. Its history stays in Activity.`);
  });
  $$(".history [data-undo]", d).forEach((b) => b.onclick = (e) => undoMove(Number(b.dataset.undo), e.currentTarget));
  d.classList.add("show");
  $("#scrim").classList.add("show");
}

function historyRow(m) {
  const what = m.kind === OUT ? `Taken by ${esc(m.person || "someone")}` : m.kind === IN ? `Received${m.person ? ` from ${esc(m.person)}` : ""}` : "Counted";
  const extra = [fmtDay(m.date) + (m.time ? ` ${m.time}` : ""), m.kind === COUNT ? `${m.qty} on the shelf` : "", m.notes].filter(Boolean).map(esc).join(" · ");
  return `<li>
    <span class="h-icon k-${m.kind}">${KIND_ICON[m.kind]}</span>
    <div class="h-main"><div class="t1">${what}</div><div class="t2" title="${extra}">${extra}</div></div>
    <div class="h-right">${chg(m.change)}<button class="icon-btn" data-undo="${m.number}" title="Delete this entry">${ICON.undo}</button></div>
  </li>`;
}

async function undoMove(number, btn) {
  armed(btn, null, async () => {
    const res = await call(() => api().delete_move(number));
    if (res) toast("Entry deleted and the stock level put back");
  });
}

function closeDrawer() {
  S.selected = null;
  $("#drawer").classList.remove("show");
  $("#scrim").classList.remove("show");
  $$("[data-n].sel").forEach((el) => el.classList.remove("sel"));
}
const drawerOpen = () => $("#drawer").classList.contains("show");

// a destructive button needs a second click within 4 seconds
function armed(btn, label, fn) {
  if (!btn.classList.contains("armed")) {
    const old = btn.innerHTML;
    btn.classList.add("armed");
    if (label) btn.textContent = label;
    else btn.title = "Click again to delete";
    btn._timer = setTimeout(() => { btn.classList.remove("armed"); btn.innerHTML = old; }, 4000);
    return;
  }
  clearTimeout(btn._timer);
  btn.disabled = true;
  fn().finally(() => { btn.disabled = false; });
}

// runs an Api call that returns the new state; shows the error and returns null on failure
async function call(fn) {
  let res;
  try { res = await fn(); } catch (e) { res = { ok: false, error: String(e) }; }
  if (!res.ok) { toast(res.error, { err: true }); return null; }
  applyState(res);
  refresh();
  return res;
}

/* ---------------------------------------------------------------- combobox */

function combo(input, { items, render, showOnFocus = false, limit = 8, onPick }) {
  const wrap = input.parentElement;
  let list = null, active = -1, shown = [];

  function close() { list?.remove(); list = null; active = -1; }
  function pick(value) { input.value = value; close(); onPick?.(value); }
  function open() {
    const q = input.value.trim().toLowerCase();
    const all = items();
    if (!q && !showOnFocus) { close(); return; }
    const starts = all.filter((x) => x.value.toLowerCase().startsWith(q));
    const words = all.filter((x) => !starts.includes(x) && x.value.toLowerCase().split(/[\s(]+/).some((w) => w.startsWith(q)));
    const contains = all.filter((x) => !starts.includes(x) && !words.includes(x) && (x.search || x.value).toLowerCase().includes(q));
    shown = (q ? [...starts, ...words, ...contains] : all).slice(0, limit);
    if (!shown.length || (shown.length === 1 && shown[0].value.toLowerCase() === q)) { close(); return; }
    if (!list) { list = document.createElement("div"); list.className = "combo-list"; wrap.appendChild(list); }
    active = q ? 0 : -1;
    paint(q);
  }
  function paint(q) {
    const hi = (s) => {
      if (!q) return esc(s);
      const i = s.toLowerCase().indexOf(q);
      return i < 0 ? esc(s) : esc(s.slice(0, i)) + `<mark>${esc(s.slice(i, i + q.length))}</mark>` + esc(s.slice(i + q.length));
    };
    list.innerHTML = shown.map((x, i) => `<div class="combo-item ${i === active ? "on" : ""}" data-i="${i}">${render(x, hi)}</div>`).join("");
    $$(".combo-item", list).forEach((el) => el.onmousedown = (e) => { e.preventDefault(); pick(shown[Number(el.dataset.i)].value); });
    list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }
  input.addEventListener("input", open);
  input.addEventListener("focus", () => showOnFocus && open());
  input.addEventListener("blur", () => setTimeout(close, 100));
  input.addEventListener("keydown", (e) => {
    if (!list) { if (e.key === "ArrowDown") { open(); e.preventDefault(); } return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      paint(input.value.trim().toLowerCase());
      e.preventDefault();
    } else if ((e.key === "Enter" || e.key === "Tab") && active >= 0) {
      pick(shown[active].value);
      if (e.key === "Enter") e.preventDefault();
    } else if (e.key === "Escape") {
      close();
      e.stopPropagation();
    }
  });
  return { close };
}

const simpleRender = (x, hi) => `<span>${hi(x.value)}</span>`;

/* a dropdown of locations or categories, whose last option swaps it for a box to type a new one */

const NOUN = { locations: "location", categories: "category", units: "unit" };

function listSelect(key, value, { id = "", blank = "None", cls = "" } = {}) {
  const values = [...S[key]];
  if (value && !values.some((v) => v.toLowerCase() === value.toLowerCase())) values.push(value);
  return `<div class="pick ${cls}" data-key="${key}" ${id ? `id="${id}"` : ""}>
    <select class="select">
      <option value="">${esc(blank)}</option>
      ${values.map((v) => `<option ${v.toLowerCase() === String(value || "").toLowerCase() ? "selected" : ""}>${esc(v)}</option>`).join("")}
      <option value="__new">＋ New ${NOUN[key]}…</option>
    </select>
    <div class="pick-new hidden"><input class="input" placeholder="New ${NOUN[key]}" autocomplete="off">
      <button type="button" class="icon-btn" title="Back to the list">${ICON.x}</button></div>
  </div>`;
}
function wirePicks(root) {
  $$(".pick", root).forEach((p) => {
    const sel = $("select", p), box = $(".pick-new", p), input = $("input", box);
    const back = () => { box.classList.add("hidden"); sel.classList.remove("hidden"); sel.value = ""; input.value = ""; };
    sel.addEventListener("change", () => {
      if (sel.value !== "__new") return;
      sel.classList.add("hidden");
      box.classList.remove("hidden");
      input.focus();
    });
    $("button", box).onclick = back;
    input.addEventListener("keydown", (e) => { if (e.key === "Escape" && !input.value) { e.stopPropagation(); back(); } });
  });
}
function pickValue(target) {
  const p = typeof target === "string" ? $("#" + target) : target;
  const sel = $("select", p);
  return sel.value === "__new" ? $(".pick-new input", p).value.trim() : sel.value;
}

/* ---------------------------------------------------------------- modals */

let form = null;   // { kind: "move" | "item" | "count", submit, snapshot }

function showModal(html, { narrow = false } = {}) {
  const m = $("#modal");
  m.className = `modal${narrow ? " narrow" : ""}`;
  m.innerHTML = html;
  $("#modal-wrap").classList.add("show");
  $$("[data-close]", m).forEach((b) => b.onclick = leaveForm);
}
function closeForm() { $("#modal-wrap").classList.remove("show"); form = null; }
const formOpen = () => $("#modal-wrap").classList.contains("show");
function formSnapshot() { return JSON.stringify($$("#modal input, #modal textarea, #modal select").map((el) => el.value)); }
function leaveForm() {
  // a form with changes needs Esc twice, so a stray key doesn't lose typing
  if (form && form.snapshot !== formSnapshot() && !form.leaving) {
    form.leaving = true;
    formError("Press Esc again to close without saving.");
    setTimeout(() => { if (form) form.leaving = false; }, 3000);
    return;
  }
  closeForm();
}
function formError(msg) {
  const el = $("#form-error");
  if (!el) return;
  el.innerHTML = msg ? `<div class="form-error">${ICON.alert}<span>${esc(msg)}</span></div>` : "";
}
const modalHead = (title) => `<div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close title="Close (Esc)">${ICON.x}</button></div>`;

/* take out / add stock */

function openMoveForm(kind = OUT, itemNo = null) {
  const first = itemNo ? byNo(itemNo) : null;
  showModal(`
    ${modalHead(kind === OUT ? "Take out stock" : "Add stock")}
    <div class="modal-body">
      <div class="seg" id="m-kind">
        <button data-k="${OUT}">${ICON.out} Take out</button>
        <button data-k="${IN}">${ICON.in} Add stock</button>
      </div>
      <div class="field"><label>Items</label><div class="lines" id="m-lines"></div>
        <button class="btn ghost sm add-line" id="m-add">${ICON.plus} Another item</button></div>
      <div class="form-grid" style="margin-top:16px">
        <div class="field"><label id="m-person-label"></label><div class="combo"><input class="input" id="m-person" autocomplete="off" spellcheck="false"></div></div>
        <div class="field"><label>Date</label><input class="input" id="m-date" type="date" max="${isoOf(today())}" value="${isoOf(today())}"></div>
        <div class="field full"><label>Notes <span class="opt">(optional)</span></label><input class="input" id="m-notes" placeholder="" autocomplete="off"></div>
      </div>
      <div id="form-error"></div>
    </div>
    <div class="modal-foot">
      <span class="hint"><span class="kbd">Ctrl</span> + <span class="kbd">Enter</span> to save</span>
      <button class="btn ghost" data-close>Cancel</button>
      <button class="btn primary" id="m-save"></button>
    </div>`);

  form = { kind: "move", type: kind, submit: submitMove };
  addLine(first);
  combo($("#m-person"), {
    items: () => S.people.map((p) => ({ value: p })),
    render: (x, hi) => `${avatar(x.value)}<span>${hi(x.value)}</span>`,
  });
  $$("#m-kind button").forEach((b) => b.onclick = () => setMoveKind(b.dataset.k));
  $("#m-add").onclick = () => { addLine(null); $$("#m-lines .l-item").pop().focus(); };
  $("#m-save").onclick = submitMove;
  setMoveKind(kind);
  form.snapshot = formSnapshot();
  setTimeout(() => (first ? $("#m-person") : $(".l-item")).focus(), 60);
}

function setMoveKind(kind) {
  form.type = kind;
  $$("#m-kind button").forEach((b) => b.classList.toggle("on", b.dataset.k === kind));
  $(".modal-head h2").textContent = kind === OUT ? "Take out stock" : "Add stock";
  $("#m-person-label").innerHTML = kind === OUT ? "Taken by" : `Received from <span class="opt">(optional)</span>`;
  $("#m-person").placeholder = kind === OUT ? "Who's taking it?" : "Supplier, or who brought it in";
  $("#m-notes").placeholder = kind === OUT ? "e.g. for the board meeting" : "e.g. order number or invoice";
  $("#m-save").innerHTML = kind === OUT ? `${ICON.out} Take out` : `${ICON.in} Add to stock`;
  // deliveries come in cartons; stock goes out one at a time
  $$("#m-lines .line").forEach((el) => { el._packs = !!(kind === IN && byNo(el._item)?.pack_size); updateHave(el); });
}

function addLine(item) {
  const el = document.createElement("div");
  el.className = "line";
  el.innerHTML = `
    <div class="combo"><input class="input l-item" placeholder="Start typing an item…" autocomplete="off" spellcheck="false" value="${item ? esc(itemLabel(item)) : ""}"></div>
    <div class="stepper"><button type="button" data-d="-1" tabindex="-1">−</button><input class="l-qty" inputmode="numeric" value="1"><button type="button" data-d="1" tabindex="-1">+</button></div>
    <button class="icon-btn l-del" title="Remove" tabindex="-1">${ICON.x}</button>
    <div class="line-opts">
      <div class="seg l-per hidden"><button type="button" data-per="1"></button><button type="button" data-per="pack"></button></div>
      <span class="l-size hidden">of <input class="input l-psize" inputmode="numeric" title="How many in each one this time"> <span class="l-size-unit"></span></span>
      <span class="have"></span>
      <label class="l-where hidden"><span>Put away in</span>${listSelect("locations", item?.location || "", { blank: "Choose…" })}</label>
    </div>`;
  $("#m-lines").appendChild(el);
  wirePicks(el);
  const input = $(".l-item", el), qty = $(".l-qty", el);
  el._item = item ? item.number : null;
  el._packs = !!(item && item.pack_size && form.type === IN);
  $$(".l-per button", el).forEach((b) => b.onclick = () => { el._packs = b.dataset.per === "pack"; updateHave(el); });
  $(".l-psize", el).value = item?.pack_size || "";
  $(".l-psize", el).addEventListener("input", () => updateHave(el));
  combo(input, {
    items: () => S.items.map((i) => ({ value: itemLabel(i), search: `${i.name} ${i.category} ${i.location} ${i.ref}`, i })),
    render: (x, hi) => `<span>${hi(x.value)}</span><span class="meta">${x.i.qty} ${esc(unitWord(x.i.unit, x.i.qty))} · ${esc(x.i.location || "—")}</span>`,
    showOnFocus: true, limit: 10,
    onPick: () => { updateHave(el); qty.focus(); qty.select(); },
  });
  input.addEventListener("input", () => updateHave(el));
  qty.addEventListener("input", () => updateHave(el));
  $$(".stepper button", el).forEach((b) => b.onclick = () => {
    qty.value = Math.max(1, (parseInt(qty.value, 10) || 0) + Number(b.dataset.d));
    updateHave(el);
  });
  $(".l-del", el).onclick = () => { if ($$("#m-lines .line").length > 1) el.remove(); else { input.value = ""; updateHave(el); } };
  updateHave(el);
}

function updateHave(el) {
  const i = itemByLabel($(".l-item", el).value);
  const have = $(".have", el), per = $(".l-per", el), where = $(".l-where", el);
  // a newly picked item: delivered in cartons by default, and put away where it usually lives
  if ((i?.number ?? null) !== el._item) {
    el._item = i?.number ?? null;
    el._packs = !!(i && i.pack_size && form.type === IN);
    $(".l-psize", el).value = i?.pack_size || "";
    const sel = $(".pick select", where);
    if (i && sel) { if (![...sel.options].some((o) => o.value === i.location)) sel.add(new Option(i.location, i.location), 1); sel.value = i.location || ""; }
  }
  const canPack = !!(i && i.pack_size);
  per.classList.toggle("hidden", !canPack);
  where.classList.toggle("hidden", !i || form.type !== IN);
  if (!canPack) el._packs = false;
  $(".l-size", el).classList.toggle("hidden", !el._packs);
  if (canPack) {
    const [one, pack] = $$("button", per);
    one.textContent = unitWord(i.unit, 2);
    pack.textContent = packWord(i, 2);
    one.classList.toggle("on", !el._packs);
    pack.classList.toggle("on", el._packs);
    $(".l-size-unit", el).textContent = unitWord(i.unit, 2);
  }
  const size = parseInt($(".l-psize", el).value, 10) || i?.pack_size || 1;
  const q = (parseInt($(".l-qty", el).value, 10) || 0) * (el._packs ? size : 1);
  if (!i) { have.textContent = ""; have.className = "have"; return; }
  const after = form.type === OUT ? i.qty - q : i.qty + q;
  have.className = `have${after < 0 ? " warn" : ""}`;
  have.textContent = after < 0 ? `Only ${qtyText(i.qty, i.unit)} in stock`
    : `${el._packs ? `= ${qtyText(q, i.unit)}${size !== i.pack_size ? " (new size, kept for next time)" : ""} · ` : ""}${i.qty} in stock → ${after} after this${i.min !== null && after <= i.min && form.type === OUT ? " (at or below minimum)" : ""}`;
}

async function submitMove() {
  const lines = [];
  for (const el of $$("#m-lines .line")) {
    const text = $(".l-item", el).value.trim();
    if (!text) continue;
    const i = itemByLabel(text);
    if (!i) { formError(`"${text}" isn't on the stock list. Pick it from the suggestions, or add it as a new item first.`); return; }
    const where = pickValue($(".l-where .pick", el));
    if (form.type === IN && where === "" && $(".l-where .pick select", el).value === "__new") { formError("Type the new location's name."); return; }
    lines.push({ item: i.number, qty: $(".l-qty", el).value, packs: el._packs, pack_size: $(".l-psize", el).value,
                 location: form.type === IN && where && where !== i.location ? where : "" });
  }
  if (!lines.length) { formError("Choose an item."); return; }
  const kind = form.type;
  const data = { kind, lines, person: $("#m-person").value, notes: $("#m-notes").value, date: $("#m-date").value };
  $("#m-save").disabled = true;
  let res;
  try { res = await api().record(data); } catch (e) { res = { ok: false, error: String(e) }; }
  if (!res.ok) { $("#m-save").disabled = false; formError(res.error); return; }
  closeForm();
  applyState(res);
  refresh();
  const nowLow = lines.map((l) => byNo(l.item)).filter((i) => i && i.status !== "OK");
  const one = lines.length === 1 ? byNo(lines[0].item) : null;
  const units = (l) => Number(l.qty) * (l.packs ? Number(l.pack_size) || byNo(l.item)?.pack_size || 1 : 1);
  const what = one
    ? (lines[0].packs ? `${lines[0].qty} ${(one.pack_name || "pack").toLowerCase()}${lines[0].qty === "1" ? "" : "s"} (${qtyText(units(lines[0]), one.unit)}) of ${one.name}`
      : `${qtyText(units(lines[0]), one.unit)} of ${one.name}`)
    : `${lines.length} items`;
  toast(`${kind === OUT ? "Taken out" : "Added"}: ${what}${one && lines[0].location ? `, put away in ${lines[0].location}` : ""}`
    + (kind === OUT && nowLow.length ? `. ${nowLow.map((i) => i.name).join(", ")} now ${nowLow.length === 1 ? "needs" : "need"} reordering` : ""),
    { err: kind === OUT && nowLow.length > 0 });
}

/* new / edit item */

function openItemForm(item = null) {
  const i = item || { number: 0, name: "", category: "", unit: "", location: "", min: null, notes: "", pack_name: "", pack_size: null };
  showModal(`
    ${modalHead(item ? `Edit ${item.name}` : "New item")}
    <div class="modal-body">
      <div class="form-grid">
        <div class="field full"><label>Name</label><input class="input" id="i-name" value="${esc(i.name)}" placeholder="e.g. A4 Printing Paper (White)" autocomplete="off"></div>
        <div class="field"><label>Location <span class="opt">(where it's kept)</span></label>${listSelect("locations", i.location, { id: "i-location", blank: "Choose…" })}</div>
        <div class="field"><label>Category</label>${listSelect("categories", i.category, { id: "i-category", blank: "Choose…" })}</div>
        <div class="field"><label>Counted in</label><div class="combo"><input class="input" id="i-unit" value="${esc(i.unit)}" placeholder="Box, pack, bottle…" autocomplete="off"></div>
          <div class="help">The single thing you take off the shelf.</div></div>
        <div class="field"><label>Delivered in <span class="opt">(optional)</span></label>
          <div class="pack-row"><input class="input" id="i-pack-name" value="${esc(i.pack_name || "")}" placeholder="Carton" autocomplete="off">
            <span>of</span><input class="input" id="i-pack-size" inputmode="numeric" value="${i.pack_size ?? ""}" placeholder="24"></div>
          <div class="help" id="i-pack-help"></div></div>
        <div class="field"><label>Minimum level <span class="opt">(optional)</span></label><input class="input" id="i-min" inputmode="numeric" value="${i.min ?? ""}" placeholder="e.g. 2">
          <div class="help">At or below this, the item shows as low.</div></div>
        ${item ? `<div class="field"><label>In stock</label><input class="input" value="${i.qty}" disabled>
          <div class="help">Change it with Take out, Add stock or Count.</div></div>`
          : `<div class="field"><label>In stock now <span class="opt">(optional)</span></label><input class="input" id="i-opening" inputmode="numeric" placeholder="Count it">
          <div class="help">Recorded as the opening count.</div></div>`}
        <div class="field full"><label>Notes <span class="opt">(optional)</span></label><textarea class="input" id="i-notes" rows="2" placeholder="Supplier, product code…">${esc(i.notes)}</textarea></div>
      </div>
      <div id="form-error"></div>
    </div>
    <div class="modal-foot">
      <span class="hint"><span class="kbd">Ctrl</span> + <span class="kbd">Enter</span> to save</span>
      <button class="btn ghost" data-close>Cancel</button>
      <button class="btn primary" id="i-save">${item ? "Save changes" : `${ICON.plus} Add item`}</button>
    </div>`);
  combo($("#i-unit"), { items: () => S.units.map((v) => ({ value: v })), render: simpleRender, showOnFocus: true, limit: 12 });
  wirePicks($("#modal"));
  const packHelp = () => {
    const name = $("#i-pack-name").value.trim(), size = parseInt($("#i-pack-size").value, 10);
    $("#i-pack-help").textContent = size > 1
      ? `Add stock lets you enter whole ${(name || "pack").toLowerCase()}s: 1 = ${size} ${unitWord($("#i-unit").value, size)}.`
      : "e.g. a carton of 24 boxes, so a delivery can be entered as cartons.";
  };
  ["#i-pack-name", "#i-pack-size", "#i-unit"].forEach((s) => $(s).addEventListener("input", packHelp));
  packHelp();
  form = { kind: "item", submit: () => submitItem(i.number) };
  $("#i-save").onclick = form.submit;
  form.snapshot = formSnapshot();
  setTimeout(() => $("#i-name").focus(), 60);
}

async function submitItem(number) {
  const data = {
    number, name: $("#i-name").value, category: pickValue("i-category"), unit: $("#i-unit").value,
    location: pickValue("i-location"), min: $("#i-min").value, notes: $("#i-notes").value,
    pack_name: $("#i-pack-name").value, pack_size: $("#i-pack-size").value,
    opening: $("#i-opening")?.value ?? "",
  };
  $("#i-save").disabled = true;
  let res;
  try { res = await api().save_item(data); } catch (e) { res = { ok: false, error: String(e) }; }
  if (!res.ok) { $("#i-save").disabled = false; formError(res.error); return; }
  closeForm();
  applyState(res);
  refresh();
  toast(number ? "Item saved" : `${data.name.trim()} added`, { action: number ? null : { label: "Open", fn: () => openDrawer(res.saved) } });
}

/* count one item */

function openCountForm(i) {
  showModal(`
    ${modalHead(`Count ${i.name}`)}
    <div class="modal-body">
      <div class="field"><label>How many are on the shelf?</label>
        <div class="stepper" style="width:180px"><button type="button" data-d="-1">−</button><input id="c-qty" inputmode="numeric" value="${i.qty}"><button type="button" data-d="1">+</button></div>
        <div class="help" id="c-help">The app thinks there ${i.qty === 1 ? "is" : "are"} ${esc(qtyText(i.qty, i.unit))}. The count replaces that.</div></div>
      <div class="field" style="margin-top:14px"><label>Notes <span class="opt">(optional)</span></label><input class="input" id="c-notes" placeholder="e.g. two packs damaged" autocomplete="off"></div>
      <div id="form-error"></div>
    </div>
    <div class="modal-foot">
      <button class="btn ghost" data-close style="margin-left:auto">Cancel</button>
      <button class="btn primary" id="c-save">${ICON.count} Save count</button>
    </div>`, { narrow: true });
  const qty = $("#c-qty");
  const help = () => {
    const n = parseInt(qty.value, 10);
    const diff = Number.isNaN(n) ? 0 : n - i.qty;
    $("#c-help").innerHTML = diff ? `${diff > 0 ? `${diff} more` : `${-diff} fewer`} than the app expected.` : `Matches what the app expected.`;
  };
  $$(".stepper button", $("#modal")).forEach((b) => b.onclick = () => { qty.value = Math.max(0, (parseInt(qty.value, 10) || 0) + Number(b.dataset.d)); help(); });
  qty.oninput = help;
  form = { kind: "count", submit: async () => {
    $("#c-save").disabled = true;
    let res;
    try { res = await api().count({ item: i.number, qty: qty.value, notes: $("#c-notes").value }); } catch (e) { res = { ok: false, error: String(e) }; }
    if (!res.ok) { $("#c-save").disabled = false; formError(res.error); return; }
    closeForm();
    applyState(res);
    refresh();
    toast(`Count saved: ${qtyText(byNo(i.number)?.qty ?? 0, i.unit)} of ${i.name}`);
  } };
  $("#c-save").onclick = form.submit;
  form.snapshot = formSnapshot();
  setTimeout(() => { qty.focus(); qty.select(); }, 60);
}

/* ---------------------------------------------------------------- activity page */

function buildActivityPage() {
  $("#page-activity").innerHTML = `<div class="page-inner">
    <div class="page-head">
      <div><div class="eyebrow">Who took what</div><h1>Activity</h1>
        <div class="sub" id="act-sub"></div></div>
      <div class="actions">
        <select class="select" id="a-period">
          <option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option>
          <option value="month">This month</option><option value="year">This year</option><option value="all">All time</option>
        </select>
        <button class="btn" id="a-export">${ICON.excel} Export</button>
      </div>
    </div>
    <div class="insights">
      <div class="panel chart-card"><h3>Taken each month</h3><div class="chart-sub">Total quantity taken out, last 6 months</div><div id="a-months"></div></div>
      <div class="panel chart-card"><h3>Who took most</h3><div class="chart-sub" id="a-people-sub"></div><div id="a-people"></div></div>
      <div class="panel chart-card"><h3>Most used items</h3><div class="chart-sub" id="a-items-sub"></div><div id="a-items"></div></div>
    </div>
    <div class="toolbar">
      <div class="chips" id="a-chips"></div>
      <div class="search">${ICON.search}<input class="input" id="a-search" placeholder="Search items, people, notes…" autocomplete="off" spellcheck="false"></div>
    </div>
    <div id="a-body"></div>
  </div>`;
  $("#a-period").onchange = (e) => { S.act.period = e.target.value; renderActivity(); };
  $("#a-search").oninput = (e) => { S.act.q = e.target.value; renderActivity(); };
  $("#a-export").onclick = exportAll;
  $("#a-body").onclick = (e) => {
    const del = e.target.closest("[data-undo]");
    if (del) { e.stopPropagation(); undoMove(Number(del.dataset.undo), del); return; }
    const row = e.target.closest("tr[data-item]");
    if (row && byNo(Number(row.dataset.item))) openDrawer(Number(row.dataset.item));
  };
}

function renderActivity() {
  $("#a-period").value = S.act.period;
  const start = periodStart(S.act.period);
  const from = start ? isoOf(start) : "";
  const inPeriod = S.moves.filter((m) => m.date >= from);
  const periodName = $("#a-period").selectedOptions[0].textContent.toLowerCase();
  const taken = inPeriod.filter((m) => m.kind === OUT);
  $("#act-sub").innerHTML = `<b>${taken.reduce((s, m) => s + m.qty, 0)}</b> taken out in ${plural(taken.length, "go", "goes")}, ${periodName}.`;

  // charts
  const t = today();
  const months = [];
  for (let k = 5; k >= 0; k--) {
    const d = new Date(t.getFullYear(), t.getMonth() - k, 1);
    const key = isoOf(d).slice(0, 7);
    months.push([MONTHS[d.getMonth()], S.moves.filter((m) => m.kind === OUT && m.date.startsWith(key)).reduce((s, m) => s + m.qty, 0), k === 0]);
  }
  const maxM = Math.max(1, ...months.map((m) => m[1]));
  $("#a-months").innerHTML = `<div class="cols">${months.map(([label, n, cur], idx) => `
    <div class="col" title="${label}: ${n}"><div class="plot"><div class="v">${n || ""}</div>
      <div class="b ${cur ? "cur" : ""}" style="height:${(100 * n / maxM).toFixed(1)}%;animation-delay:${idx * 50}ms"></div></div>
      <div class="m">${label}</div></div>`).join("")}</div>`;
  const tally = (keyFn) => {
    const map = new Map();
    for (const m of taken) { const k = keyFn(m); if (k) map.set(k, (map.get(k) || 0) + m.qty); }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  };
  $("#a-people-sub").textContent = `Quantity taken, ${periodName}`;
  $("#a-items-sub").textContent = `Quantity taken, ${periodName}`;
  $("#a-people").innerHTML = barList(tally((m) => m.person));
  $("#a-items").innerHTML = barList(tally((m) => byNo(m.item) ? itemLabel(byNo(m.item)) : m.item_name));

  // list
  const counts = { "": inPeriod.length, [OUT]: taken.length, [IN]: inPeriod.filter((m) => m.kind === IN).length, [COUNT]: inPeriod.filter((m) => m.kind === COUNT).length };
  $("#a-chips").innerHTML = [["", "All"], [OUT, "Taken"], [IN, "Received"], [COUNT, "Counts"]].map(([k, label]) =>
    `<button class="chip ${S.act.kind === k ? "on" : ""}" data-k="${k}">${label} <span class="n">${counts[k]}</span></button>`).join("");
  $$("#a-chips .chip").forEach((c) => c.onclick = () => { S.act.kind = c.dataset.k; renderActivity(); });

  const words = S.act.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = inPeriod.filter((m) => (!S.act.kind || m.kind === S.act.kind)
    && words.every((w) => `${m.item_name} ${m.person} ${m.notes} ${KIND_LABEL[m.kind]}`.toLowerCase().includes(w))).sort(moveDesc);
  if (!list.length) {
    $("#a-body").innerHTML = `<div class="panel empty">${ICON.chart}<h3>Nothing here</h3><div>No ${S.act.kind ? KIND_LABEL[S.act.kind].toLowerCase() + " " : ""}entries ${periodName}${words.length ? " match the search" : ""}.</div></div>`;
    return;
  }
  const shown = list.slice(0, 500);
  $("#a-body").innerHTML = `<div class="panel"><table class="grid">
    <thead><tr><th>When</th><th>Item</th><th>Movement</th><th class="r">Change</th><th class="r">Left</th><th>Person</th><th>Notes</th><th></th></tr></thead>
    <tbody>${shown.map((m) => {
      const i = byNo(m.item);
      return `<tr class="click" data-item="${m.item}">
        <td><div class="t-name" style="font-weight:500">${esc(fmtDay(m.date))}</div><div class="t-sub">${esc(m.time || "")}</div></td>
        <td><div class="t-name">${esc(m.item_name)}</div><div class="t-sub">${i ? esc(i.location || "") : "Deleted item"}</div></td>
        <td>${kindPill(m.kind)}</td>
        <td class="r">${chg(m.change)}</td>
        <td class="r num t-dim">${m.after}</td>
        <td>${m.person ? `<span class="who">${avatar(m.person)}<span>${esc(m.person)}</span></span>` : `<span class="t-dim">—</span>`}</td>
        <td class="t-dim" style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(m.notes)}">${esc(m.notes || "")}</td>
        <td class="r"><button class="icon-btn row-del" data-undo="${m.number}" title="Delete this entry">${ICON.undo}</button></td>
      </tr>`;
    }).join("")}</tbody></table>
    ${list.length > shown.length ? `<div class="muted-note" style="padding:12px 16px">Showing the latest 500 of ${list.length}. Export to Excel for the rest.</div>` : ""}</div>`;
}

function barList(rows) {
  if (!rows.length) return `<div class="muted-note">Nothing taken in this period.</div>`;
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return `<div class="bars">${rows.map(([label, n], idx) => `
    <div class="bar-row" title="${esc(label)}: ${n}"><span class="lbl">${esc(label)}</span><span class="val">${n}</span>
      <span class="track"><span class="fill" style="width:${(100 * n / max).toFixed(1)}%;animation-delay:${idx * 50}ms"></span></span></div>`).join("")}</div>`;
}

/* ---------------------------------------------------------------- stock-take page */

function buildTakePage() {
  $("#page-take").innerHTML = `<div class="page-inner">
    <div class="page-head">
      <div><div class="eyebrow">Count the shelves</div><h1>Stock-take</h1>
        <div class="sub" id="take-sub"></div></div>
      <div class="actions">
        <button class="btn" id="t-print">${ICON.print} Print count sheet</button>
        <button class="btn primary lg" id="t-save">${ICON.count} Save stock-take</button>
      </div>
    </div>
    <div class="panel take-bar">
      <div class="progress"><div class="p-text"><span id="t-progress"></span><span id="t-diffs"></span></div><div class="meter"><i id="t-bar" style="width:0"></i></div></div>
      <button class="btn ghost sm" id="t-clear">Clear</button>
    </div>
    <div id="take-body"></div>
  </div>`;
  $("#t-print").onclick = printSheet;
  $("#t-save").onclick = saveTake;
  $("#t-clear").onclick = (e) => {
    if (!Object.keys(S.take.counted).length && !Object.keys(S.take.min).length) return;
    armed(e.currentTarget, "Click again to clear", async () => { S.take = { counted: {}, min: {} }; saveDraft(); renderTake(); });
  };
  $("#take-body").addEventListener("input", (e) => {
    const el = e.target;
    const n = el.dataset.n;
    if (!n) return;
    const bucket = el.dataset.f === "min" ? S.take.min : S.take.counted;
    if (el.value.trim() === "" && el.dataset.f === "counted") delete bucket[n];
    else bucket[n] = el.value.trim();
    saveDraft();
    updateTakeRow(Number(n));
    updateTakeSummary();
  });
  $("#take-body").addEventListener("keydown", (e) => {
    // Enter moves down the count column, like a spreadsheet
    if (e.key !== "Enter" || !e.target.dataset.n) return;
    const col = $$(`#take-body input[data-f="${e.target.dataset.f}"]`);
    col[col.indexOf(e.target) + (e.shiftKey ? -1 : 1)]?.focus();
    e.preventDefault();
  });
}

function takeGroups() {
  const groups = new Map();
  for (const i of [...S.items].sort((a, b) => a.name.localeCompare(b.name))) {
    const k = i.location || "No location";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  }
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

function renderTake() {
  const counts = S.moves.filter((m) => m.kind === COUNT && m.notes === "Stock-take").map((m) => m.date).sort();
  const last = counts[counts.length - 1];
  $("#take-sub").innerHTML = `Type what's on each shelf. Leave blank anything you didn't count.${last ? ` Last stock-take: <b>${esc(fmtDate(last, true))}</b>.` : ""}`;
  $("#take-body").innerHTML = takeGroups().map(([loc, items]) => `
    <div class="panel take-group">
      <h3>${ICON.pin}${esc(loc)} <span class="n">${items.length}</span></h3>
      <table class="grid">
        <thead><tr><th>Item</th><th>Unit</th><th class="r">Expected</th><th>Counted</th><th>Difference</th><th>Min level</th><th>Last counted</th></tr></thead>
        <tbody>${items.map((i) => `
          <tr data-row="${i.number}">
            <td><div class="t-name">${esc(i.name)}</div><div class="t-sub">${esc(i.ref)}</div></td>
            <td class="t-dim">${esc(i.unit || "—")}</td>
            <td class="r num"><b>${i.qty}</b></td>
            <td><input class="input take-input ${S.take.counted[i.number] != null ? "filled" : ""}" data-n="${i.number}" data-f="counted" inputmode="numeric" placeholder="—" value="${esc(S.take.counted[i.number] ?? "")}"></td>
            <td class="d-cell"></td>
            <td><input class="input take-input" data-n="${i.number}" data-f="min" inputmode="numeric" placeholder="none" value="${esc(S.take.min[i.number] ?? i.min ?? "")}"></td>
            <td class="t-dim">${i.last_counted ? esc(fmtDate(i.last_counted)) : "Never"}</td>
          </tr>`).join("")}</tbody>
      </table>
    </div>`).join("") || `<div class="panel empty">${ICON.inbox}<h3>No items to count</h3></div>`;
  S.items.forEach((i) => updateTakeRow(i.number));
  updateTakeSummary();
}

function updateTakeRow(n) {
  const row = $(`#take-body tr[data-row="${n}"]`);
  const i = byNo(n);
  if (!row || !i) return;
  const v = S.take.counted[n];
  const input = $('input[data-f="counted"]', row);
  input.classList.toggle("filled", v != null && v !== "");
  const c = parseInt(v, 10);
  const diff = Number.isNaN(c) ? null : c - i.qty;
  $(".d-cell", row).innerHTML = diff === null ? "" : `<span class="diff ${diff > 0 ? "up" : diff < 0 ? "down" : "same"}">${diff === 0 ? "✓" : signed(diff)}</span>`;
}

function takeRows() {
  const rows = [];
  for (const i of S.items) {
    const r = { item: i.number };
    const c = S.take.counted[i.number];
    if (c != null && c !== "") r.counted = c;
    const m = S.take.min[i.number];
    if (m !== undefined && String(m) !== String(i.min ?? "")) r.min = m;
    if ("counted" in r || "min" in r) rows.push(r);
  }
  return rows;
}

function updateTakeSummary() {
  const total = S.items.length;
  const done = S.items.filter((i) => S.take.counted[i.number] != null && S.take.counted[i.number] !== "").length;
  const diffs = S.items.filter((i) => { const c = parseInt(S.take.counted[i.number], 10); return !Number.isNaN(c) && c !== i.qty; }).length;
  $("#t-progress").textContent = `${done} of ${total} counted`;
  $("#t-diffs").textContent = done ? (diffs ? `${plural(diffs, "difference")} found` : "No differences so far") : "";
  $("#t-bar").style.width = `${total ? (100 * done) / total : 0}%`;
  $("#t-save").disabled = !takeRows().length;
  $("#nav-take").textContent = done ? `${done} counted` : "";
}

async function saveTake() {
  const rows = takeRows();
  if (!rows.length) return;
  $("#t-save").disabled = true;
  let res;
  try { res = await api().stock_take(rows); } catch (e) { res = { ok: false, error: String(e) }; }
  if (!res.ok) { $("#t-save").disabled = false; toast(res.error, { err: true }); return; }
  S.take = { counted: {}, min: {} };
  saveDraft();
  applyState(res);
  renderTake();
  const low = S.items.filter((i) => i.status !== "OK").length;
  toast(`Stock-take saved: ${plural(res.counted, "item")} counted${low ? ` · ${low} to reorder` : ""}`,
    { action: low ? { label: "Show", fn: () => { S.view = "low"; showPage("stock"); } } : null });
}

function printSheet() {
  $("#print-sheet").innerHTML = `
    <h1>Stock-take count sheet</h1>
    <div class="ps-sub">StockBay · printed ${esc(fmtDate(isoOf(today()), true))} · Counted by: ____________________</div>
    ${takeGroups().map(([loc, items]) => `<h2>${esc(loc)}</h2>
      <table><thead><tr><th>Item</th><th>Unit</th><th>Expected</th><th>Counted</th><th>Notes</th></tr></thead>
      <tbody>${items.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.unit)}</td><td>${i.qty}</td><td class="box"></td><td></td></tr>`).join("")}</tbody></table>`).join("")}`;
  window.print();
}

/* ---------------------------------------------------------------- locations & lists page */

const LIST_INFO = {
  locations: { title: "Locations", field: "location", icon: ICON.pin, colour: "orange", help: "Where things are kept" },
  categories: { title: "Categories", field: "category", icon: ICON.grid, colour: "blue", help: "How items are grouped" },
  units: { title: "Units", field: "unit", icon: ICON.box, colour: "green", help: "What items are counted in" },
};

function buildListsPage() {
  $("#page-lists").innerHTML = `<div class="page-inner">
    <div class="page-head">
      <div><div class="eyebrow">Set up</div><h1>Locations &amp; lists</h1>
        <div class="sub">Renaming one updates every item that uses it. To remove one that's in use, choose where its items go.</div></div>
    </div>
    <div class="lists-grid" id="lists"></div>
  </div>`;
  $("#lists").addEventListener("click", listClick);
  $("#lists").addEventListener("submit", (e) => {
    e.preventDefault();
    const card = e.target.closest("[data-key]");
    const input = $("input", e.target);
    listAction({ list: card.dataset.key, action: "add", value: input.value }, `${input.value.trim()} added`);
  });
}

function renderLists() {
  $("#lists").innerHTML = Object.entries(LIST_INFO).map(([key, info]) => {
    const used = (v) => S.items.filter((i) => (i[info.field] || "").toLowerCase() === v.toLowerCase()).length;
    return `<div class="panel list-card" data-key="${key}">
      <div class="lc-head"><span class="kpi-icon ${info.colour}">${info.icon}</span>
        <div><h3>${info.title}</h3><div class="lc-sub">${info.help}</div></div><span class="lc-n">${S[key].length}</span></div>
      <ul class="lc-rows">${S[key].map((v) => {
        const n = used(v);
        return `<li data-v="${esc(v)}">
          <span class="lc-name">${key === "categories" ? `<span class="cat" style="--c:${catColour(v)};color:inherit;font-size:13.5px">${esc(v)}</span>` : esc(v)}</span>
          ${n ? (key === "units" ? `<span class="lc-count">${plural(n, "item")}</span>` : `<button class="link lc-count" data-act="show">${plural(n, "item")}</button>`) : `<span class="lc-count t-dim">Not used</span>`}
          <button class="icon-btn" data-act="rename" title="Rename">${ICON.edit}</button>
          <button class="icon-btn" data-act="remove" title="Remove">${ICON.x}</button>
        </li>`;
      }).join("") || `<li class="t-dim">None yet.</li>`}</ul>
      <form class="lc-add"><input class="input" placeholder="Add a ${NOUN[key]}" autocomplete="off"><button class="btn sm" type="submit">${ICON.plus} Add</button></form>
    </div>`;
  }).join("");
}

async function listAction(data, done) {
  const res = await call(() => api().list_action(data));
  if (res && done) toast(done);
  return res;
}

function listClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const li = btn.closest("li"), key = btn.closest("[data-key]").dataset.key, value = li.dataset.v;
  const info = LIST_INFO[key];
  const users = S.items.filter((i) => (i[info.field] || "").toLowerCase() === value.toLowerCase());
  const act = btn.dataset.act;
  if (act === "show") {
    S.view = "all"; S.q = ""; S.category = ""; S.location = "";
    if (key === "locations") S.location = value; else S.category = value;
    $("#f-search").value = "";
    showPage("stock");
  } else if (act === "rename") {
    li.innerHTML = `<input class="input lc-input" value="${esc(value)}" autocomplete="off">
      <button class="btn sm primary" data-act="save-rename">Save</button><button class="btn sm ghost" data-act="cancel">Cancel</button>`;
    const input = $("input", li);
    input.focus(); input.select();
    input.onkeydown = (k) => { if (k.key === "Enter") $("[data-act=save-rename]", li).click(); if (k.key === "Escape") { k.stopPropagation(); renderLists(); } };
  } else if (act === "save-rename") {
    const to = $("input", li).value.trim();
    if (!to || to === value) { renderLists(); return; }
    listAction({ list: key, action: "rename", value, new: to }, `Renamed to ${to}${users.length ? `: ${plural(users.length, "item")} updated` : ""}`);
  } else if (act === "cancel") {
    renderLists();
  } else if (act === "remove") {
    if (!users.length) { armed(btn, null, () => listAction({ list: key, action: "remove", value }, `${value} removed`)); return; }
    const others = S[key].filter((v) => v !== value);
    li.innerHTML = `<span class="lc-move">Move ${plural(users.length, "item")} to</span>
      <select class="select lc-input">${key === "locations" ? "" : `<option value="">No ${NOUN[key]}</option>`}${others.map((v) => `<option>${esc(v)}</option>`).join("")}</select>
      <button class="btn sm danger armed" data-act="save-remove">Remove</button><button class="btn sm ghost" data-act="cancel">Cancel</button>`;
  } else if (act === "save-remove") {
    const to = $("select", li).value;
    listAction({ list: key, action: "remove", value, move_to: to }, `${value} removed${to ? `, items moved to ${to}` : ""}`);
  }
}

/* ---------------------------------------------------------------- shelf labels (Avery L7163) */

// Code 128 bar and space widths for each symbol value, 0 to 106 (106 = stop)
const C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 " +
  "122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 " +
  "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 " +
  "113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 " +
  "431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 " +
  "241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 " +
  "131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112").split(" ");

// a Code 128 (set B) barcode as SVG, for a USB scanner to read back into the search box
function barcode(text) {
  const codes = [104, ...[...text].map((c) => c.charCodeAt(0) - 32)];
  codes.push(codes.reduce((sum, c, i) => sum + c * (i || 1), 0) % 103, 106);
  let x = 10, bars = "";
  [...codes.map((c) => C128[c]).join("")].forEach((w, i) => {
    if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="30"/>`;
    x += Number(w);
  });
  return `<svg class="bc" viewBox="0 0 ${x + 10} 30" preserveAspectRatio="none">${bars}</svg>`;
}

const LABEL_SET = { skip: 0, picked: null };

function openLabels() {
  const groups = takeGroups();
  if (!LABEL_SET.picked) LABEL_SET.picked = new Set(S.items.map((i) => i.number));
  showModal(`
    ${modalHead("Print shelf labels")}
    <div class="modal-body">
      <p class="t-dim" style="margin:0 0 14px">For Avery L7163 sheets: 14 labels (2 × 7) on A4. Each label shows the item, where it's kept,
        its minimum and a barcode a scanner can read into the search box.</p>
      <div class="label-pick">${groups.map(([loc, items]) => `
        <div class="lp-group"><label class="lp-head"><input type="checkbox" data-loc="${esc(loc)}"> ${esc(loc)} <span class="t-dim">${items.length}</span></label>
          ${items.map((i) => `<label class="lp-item"><input type="checkbox" data-n="${i.number}" ${LABEL_SET.picked.has(i.number) ? "checked" : ""}> ${esc(i.name)}</label>`).join("")}
        </div>`).join("")}</div>
      <div class="form-grid" style="margin-top:16px">
        <div class="field"><label>Start at label <span class="opt">(to use up a part-used sheet)</span></label>
          <select class="select" id="lb-start">${Array.from({ length: 14 }, (_, k) => `<option value="${k}" ${LABEL_SET.skip === k ? "selected" : ""}>${k + 1}${k ? ` (skips ${k} used)` : " (a fresh sheet)"}</option>`).join("")}</select></div>
        <div class="field"><label>&nbsp;</label><div class="lb-sum" id="lb-sum"></div></div>
      </div>
      <div class="help" style="margin-top:12px">In the print window, set Scale to 100% (or "Actual size") and Margins to None. Print a test on plain paper first and hold it against a sheet of labels.</div>
    </div>
    <div class="modal-foot">
      <button class="btn ghost sm" id="lb-all">Select all</button><button class="btn ghost sm" id="lb-none" style="margin-right:auto">Select none</button>
      <button class="btn ghost" data-close>Cancel</button>
      <button class="btn primary" id="lb-print">${ICON.print} Print</button>
    </div>`);
  const box = $("#modal");
  const sync = () => {
    $$(".lp-group", box).forEach((g) => {
      const items = $$("input[data-n]", g), on = items.filter((c) => c.checked).length;
      const head = $("input[data-loc]", g);
      head.checked = on === items.length; head.indeterminate = on > 0 && on < items.length;
    });
    LABEL_SET.picked = new Set($$("input[data-n]:checked", box).map((c) => Number(c.dataset.n)));
    LABEL_SET.skip = Number($("#lb-start").value);
    const n = LABEL_SET.picked.size, sheets = Math.ceil((n + LABEL_SET.skip) / 14);
    $("#lb-sum").textContent = n ? `${plural(n, "label")} on ${plural(sheets, "sheet")}` : "No items chosen";
    $("#lb-print").disabled = !n;
  };
  box.addEventListener("change", (e) => {
    if (e.target.dataset.loc !== undefined) $$("input[data-n]", e.target.closest(".lp-group")).forEach((c) => c.checked = e.target.checked);
    sync();
  });
  $("#lb-all").onclick = () => { $$("input[data-n]", box).forEach((c) => c.checked = true); sync(); };
  $("#lb-none").onclick = () => { $$("input[data-n]", box).forEach((c) => c.checked = false); sync(); };
  $("#lb-print").onclick = () => printLabels(takeGroups().flatMap(([, items]) => items).filter((i) => LABEL_SET.picked.has(i.number)), LABEL_SET.skip);
  form = { kind: "labels", submit: () => $("#lb-print").click() };
  sync();
  form.snapshot = formSnapshot();
}

function printLabels(items, skip) {
  const cells = [...Array(skip).fill(null), ...items];
  const sheets = [];
  for (let k = 0; k < cells.length; k += 14) sheets.push(cells.slice(k, k + 14));
  $("#print-sheet").innerHTML = sheets.map((sheet) => `<div class="label-sheet">${sheet.map((i) => i ? `
    <div class="label">
      <div class="lb-name">${esc(i.name)}</div>
      <div class="lb-meta">${esc(i.location || "")}${i.category ? ` · ${esc(i.category)}` : ""}</div>
      <div class="lb-foot">
        <div class="lb-min">${i.min !== null ? `Reorder at <b>${i.min}</b>${i.unit ? ` ${esc(unitWord(i.unit, i.min))}` : ""}` : ""}${i.pack_size ? `<br>${esc(packText(i))}` : ""}</div>
        <div class="lb-code">${barcode(i.ref)}<div>${esc(i.ref)}</div></div>
      </div>
    </div>` : `<div class="label"></div>`).join("")}</div>`).join("");
  document.body.classList.add("printing-labels");
  window.print();
  document.body.classList.remove("printing-labels");
}

/* ---------------------------------------------------------------- shell */

async function exportAll() {
  const res = await api().export();
  if (res.cancelled) return;
  if (!res.ok) { toast(res.error, { err: true }); return; }
  toast("Exported to Excel", { action: { label: "Open", fn: () => api().open_path(res.path) } });
}

function markNav() {
  $$(".nav-item[data-page]").forEach((b) => b.classList.toggle("active",
    b.dataset.page === S.page && (S.page !== "stock" || (b.dataset.view === "low") === (S.view === "low"))));
}

function showPage(page) {
  S.page = page;
  for (const p of ["stock", "activity", "take", "lists"]) $(`#page-${p}`).classList.toggle("hidden", p !== page);
  if (page !== "stock") closeDrawer();
  markNav();
  refresh();
}

function toast(msg, { err = false, action = null } = {}) {
  const el = document.createElement("div");
  el.className = `toast ${err ? "err" : ""}`;
  el.innerHTML = `${err ? ICON.alert : ICON.ok}<span>${esc(msg)}</span>${action ? `<button class="link">${esc(action.label)}</button>` : ""}`;
  if (action) $(".link", el).onclick = () => { action.fn(); el.remove(); };
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), 5500);
}

const THEMES = ["system", "light", "dark"];
function applyTheme(choice) {
  const dark = choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const root = document.documentElement;
  root.classList.add("no-anim");  // switch colours instantly, not via each element's transition
  root.dataset.theme = dark ? "dark" : "light";
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("no-anim")));
  $("#theme-label").textContent = `Theme: ${choice[0].toUpperCase()}${choice.slice(1)}`;
}
const currentTheme = () => pref("theme", "system");

function wireShell() {
  $$(".nav-item[data-page]").forEach((b) => b.onclick = () => {
    if (b.dataset.page === "stock") S.view = b.dataset.view || "all";
    showPage(b.dataset.page);
  });
  $("#nav-export").onclick = exportAll;
  $("#nav-labels").onclick = openLabels;
  $("#nav-folder").onclick = () => api().open_data_folder();
  $("#nav-theme").onclick = () => {
    const next = THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length];
    setPref("theme", next);
    applyTheme(next);
    api().set_theme(next);
  };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(currentTheme()));
  $("#scrim").onclick = closeDrawer;
  $("#modal-wrap").onmousedown = (e) => { if (e.target.id === "modal-wrap") leaveForm(); };

  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (formOpen()) {
      if (e.key === "Escape") { leaveForm(); e.preventDefault(); }
      else if (e.key === "Enter" && e.ctrlKey) { form?.submit(); e.preventDefault(); }
      return;
    }
    if (e.key === "Escape") { if (drawerOpen()) closeDrawer(); else if (S.page === "stock" && S.q) clearSearch(); return; }
    if (typing) return;
    const k = e.key.toLowerCase();
    // a scanner types the label's "ITM-0012" then Enter: the I sends it to the search box
    if (k === "i" && !e.ctrlKey) { if (S.page !== "stock") showPage("stock"); closeDrawer(); $("#f-search").value = ""; S.q = ""; $("#f-search").focus(); return; }
    if (k === "t" && !e.ctrlKey) { openMoveForm(OUT, drawerOpen() ? S.selected : null); e.preventDefault(); }
    else if (k === "r" && !e.ctrlKey) { openMoveForm(IN, drawerOpen() ? S.selected : null); e.preventDefault(); }
    else if (k === "n" && !e.ctrlKey) { openItemForm(); e.preventDefault(); }
    else if (k === "e" && drawerOpen() && S.selected) { openItemForm(byNo(S.selected)); e.preventDefault(); }
    else if (k === "c" && drawerOpen() && S.selected) { openCountForm(byNo(S.selected)); e.preventDefault(); }
    else if (e.key === "/" || (k === "f" && e.ctrlKey)) { if (S.page !== "stock") showPage("stock"); $("#f-search").focus(); e.preventDefault(); }
  });
}

async function start() {
  applyTheme(currentTheme());
  buildStockPage();
  buildActivityPage();
  buildTakePage();
  buildListsPage();
  wireShell();
  const res = await api().load();
  if (!res.ok) {
    $("#page-stock").innerHTML = `<div class="empty">${ICON.alert}<h3>The stock files couldn't be opened</h3><div>${esc(res.error)}</div></div>`;
    return;
  }
  applyState(res);
  refresh();
  const low = S.items.filter((i) => i.status !== "OK").length;
  if (low) toast(`${plural(low, "item")} at or below the minimum level`, { err: true,
    action: { label: "Show", fn: () => { S.view = "low"; showPage("stock"); } } });
}

if (window.pywebview?.api) start();
else window.addEventListener("pywebviewready", start);
