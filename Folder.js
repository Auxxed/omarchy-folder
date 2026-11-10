.pragma library

// Decisions and wording for the Folder widget, kept out of the QML so node
// can test them (tests/test_folder.js).

var FOLDER_ID = "auxxed.folder"

// Material Design glyphs from the Nerd Font.
var GLYPH = {
  closed: "\u{F024B}",
  open: "\u{F0770}",
  empty: "\u{F0256}",
  inside: "\u{F0132}",
  outside: "\u{F0131}"
}

var MAX_NAMES = 6
var HOVER_CLOSE_MS = 700
var REVEAL_SPREAD = 0.35

function plain(value, max) {
  var text = String(value === undefined || value === null ? "" : value)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]/g, "")
    // The bar's tooltip reads markup, so an ampersand becomes a word.
    .replace(/\s*&\s*/g, " and ")
    .replace(/\s+/g, " ")
    .trim()
  var limit = max > 0 ? max : 80
  return text.length > limit ? text.slice(0, limit - 1) + "…" : text
}

function isFolder(id) {
  return String(id || "") === FOLDER_ID
}

// A folder holds the widgets on its inner side, the side facing the middle
// of the bar: after it in the left section (the top one on a vertical bar),
// before it in the right section. The center section folds after.
function side(region) {
  return region === "right" ? "before" : "after"
}

// ids: one row of widget ids in bar order. index: the folder's place in it.
// The folder holds every widget on its side up to the next folder or the end
// of the row. Returns { start, end }, end exclusive.
function memberRange(ids, index, region) {
  var list = Array.isArray(ids) ? ids : []
  if (!(index >= 0 && index < list.length)) return { start: 0, end: 0 }
  if (side(region) === "after") {
    var end = index + 1
    while (end < list.length && !isFolder(list[end])) end++
    return { start: index + 1, end: end }
  }
  var start = index
  while (start > 0 && !isFolder(list[start - 1])) start--
  return { start: start, end: index }
}

// Where a bar row starts in its section. The centre section is drawn as two
// rows around its anchored widget, so a row is a run of the section, not
// always all of it. -1 when the row is not a run of the section (the layout
// changed under us).
function rowOffset(sectionIds, rowIds) {
  var section = Array.isArray(sectionIds) ? sectionIds : []
  var row = Array.isArray(rowIds) ? rowIds : []
  if (row.length === 0) return -1
  for (var o = 0; o + row.length <= section.length; o++) {
    var match = true
    for (var k = 0; k < row.length; k++) {
      if (section[o + k] !== row[k]) { match = false; break }
    }
    if (match) return o
  }
  return -1
}

// Layout entries are { id, ...settings }; older ones may be bare strings.
function entryIds(entries) {
  return (Array.isArray(entries) ? entries : []).map(function(e) {
    if (typeof e === "string") return e
    return e && e.id !== undefined && e.id !== null ? String(e.id) : ""
  })
}

// How many folders come before ids[index].
function folderOrdinal(ids, index) {
  var n = 0
  var list = Array.isArray(ids) ? ids : []
  for (var i = 0; i < index && i < list.length; i++) if (isFolder(list[i])) n++
  return n
}

// Where the ordinal-th folder is in ids, or -1.
function nthFolderIndex(ids, ordinal) {
  var seen = -1
  var list = Array.isArray(ids) ? ids : []
  for (var i = 0; i < list.length; i++) {
    if (!isFolder(list[i])) continue
    seen++
    if (seen === ordinal) return i
  }
  return -1
}

// The folder's place and members in shell.json's own order, which is the
// order a move speaks. The bar draws a normalised copy (the tray pinned to
// the inner edge), so the drawn index can be one off; counting folders is
// not, because normalising never moves one.
function rawModel(rawLayout, region, ordinal) {
  var ids = entryIds(rawLayout && rawLayout[region])
  var index = nthFolderIndex(ids, ordinal)
  if (index < 0) return null
  return { ids: ids, folderIndex: index, range: memberRange(ids, index, region) }
}

function inRange(range, index) {
  return !!range && index >= range.start && index < range.end
}

// The placement for `omarchy-shell shell moveBarWidget` that puts the widget
// at fromSection[fromIndex] into the folder at section[folderIndex], whose
// members are range (section indices). The shell takes the widget out first
// and then inserts at `index`, so indices past it shift down by one. A put
// away widget goes to the far end of the folder, the end the folder opens
// towards last. null when there is nothing to move.
function tuckPlacement(section, range, folderIndex, fromSection, fromIndex) {
  if (!range || fromIndex < 0 || folderIndex < 0) return null
  var dir = side(section)
  var index
  if (fromSection === section) {
    if (fromIndex === folderIndex || inRange(range, fromIndex)) return null
    if (dir === "after") index = fromIndex < folderIndex ? range.end - 1 : range.end
    else index = fromIndex < range.start ? range.start - 1 : range.start
  } else {
    index = dir === "after" ? range.end : range.start
  }
  return { section: section, index: index, fromSection: fromSection, fromIndex: fromIndex }
}

// The placement that brings a member back out, right beside the folder on
// its outer side. After the shell takes it out, the folder's own index is
// where that is in both directions.
function untuckPlacement(section, range, folderIndex, fromIndex) {
  if (!inRange(range, fromIndex) || folderIndex < 0) return null
  return { section: section, index: folderIndex, fromSection: section, fromIndex: fromIndex }
}

// How far one member has faded in while the folder opens (reveal 0..1). The
// one next to the folder comes first; `order` counts outwards from it.
function revealOpacity(reveal, order, count) {
  var r = Math.max(0, Math.min(1, Number(reveal) || 0))
  if (!(count > 1)) return r
  var start = (Math.max(0, Math.min(order, count - 1)) / (count - 1)) * REVEAL_SPREAD
  return Math.max(0, Math.min(1, (r - start) / (1 - REVEAL_SPREAD)))
}

// "auxxed.markets" reads "Markets", for widgets the bar has no name for.
function prettyId(id) {
  var parts = String(id || "").split(".")
  var last = parts[parts.length - 1] || String(id || "")
  return last.split(/[-_]+/).filter(function(w) { return w !== "" })
    .map(function(w) { return w.charAt(0).toUpperCase() + w.slice(1) }).join(" ") || "Widget"
}

function displayName(meta, id) {
  var name = meta && typeof meta.displayName === "string" ? plain(meta.displayName, 40) : ""
  return name !== "" ? name : prettyId(id)
}

function sectionLabel(region, vertical) {
  if (region === "left") return vertical ? "Top" : "Left"
  if (region === "right") return vertical ? "Bottom" : "Right"
  return "Middle"
}

function countText(n) {
  return n === 1 ? "1 widget" : n + " widgets"
}

function nameList(names) {
  var list = (Array.isArray(names) ? names : []).map(function(n) { return plain(n, 40) })
  if (list.length <= MAX_NAMES) return list.join(", ")
  return list.slice(0, MAX_NAMES - 1).join(", ") + " and " + (list.length - MAX_NAMES + 1) + " more"
}

function tooltip(names, open, ready) {
  if (!ready) return "Folder\nThis bar is not one the folder knows how to tidy"
  var count = Array.isArray(names) ? names.length : 0
  if (count === 0) return "Empty folder\nRight click to choose what goes in"
  return "Folder: " + countText(count) + "\n" + nameList(names) + "\n" +
    (open ? "Click to fold them away" : "Click to open") + " · right click to choose"
}

function barText(open, count, showCount) {
  var glyph = count === 0 ? GLYPH.empty : (open ? GLYPH.open : GLYPH.closed)
  return glyph + (showCount && count > 0 && !open ? " " + count : "")
}

// Seconds after the pointer leaves the folder's row before it folds away by
// itself; 0 keeps it open until clicked.
function autoCloseSeconds(value) {
  var n = Number(value)
  if (!isFinite(n) || n <= 0) return 0
  return Math.min(600, Math.round(n))
}

var CLOSE_CHOICES = [
  { value: "0", label: "Never", tooltip: "Stay open until the folder is clicked again" },
  { value: "4", label: "4 s", tooltip: "Fold away 4 seconds after the pointer leaves" },
  { value: "8", label: "8 s", tooltip: "Fold away 8 seconds after the pointer leaves" },
  { value: "20", label: "20 s", tooltip: "Fold away 20 seconds after the pointer leaves" }
]

// The choice to light up for a hand-written value: the nearest one.
function closeChoice(value) {
  var s = autoCloseSeconds(value)
  var best = CLOSE_CHOICES[0]
  for (var i = 1; i < CLOSE_CHOICES.length; i++) {
    var c = CLOSE_CHOICES[i]
    if (Math.abs(Number(c.value) - s) < Math.abs(Number(best.value) - s)) best = c
  }
  return best.value
}

function closeDelayMs(hoverOpen, autoClose) {
  if (hoverOpen) return HOVER_CLOSE_MS
  var s = autoCloseSeconds(autoClose)
  return s > 0 ? s * 1000 : 0
}

// A folder is known by its monitor, section and how many folders come
// before it there, which a bar rebuild does not change.
function stateKey(screen, region, ordinal) {
  return String(screen || "") + "|" + String(region || "") + "|" + Math.max(0, Math.floor(Number(ordinal) || 0))
}

function moveError(stdout, exitCode) {
  var text = plain(stdout, 160)
  if (exitCode === 0 && text === "ok") return ""
  if (text === "" || text === "ok") return "The shell did not move it (exit " + exitCode + ")"
  return text
}

// The folder `omarchy-shell folder tuck <id>` uses: the first in the
// widget's own section, else the first anywhere. folders are in reading
// order.
function pickTuckFolder(folders, widgetSection) {
  var list = Array.isArray(folders) ? folders : []
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].section === widgetSection) return list[i]
  }
  return list.length > 0 ? list[0] : null
}

// Ids look like "auxxed.markets": letters, digits, dots, dashes and
// underscores. Anything else from IPC is not a widget.
function validId(id) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(String(id || ""))
}

// The bar's sections in reading order. Since the shell's widget pool the
// middle is three lists: what comes before the centred box, the box itself,
// and what comes after it. An older layout has only left, center and right.
var SECTIONS = ["left", "centerBegin", "center", "centerEnd", "right"]

// The sections this layout really has, in reading order.
function layoutSections(layout) {
  return SECTIONS.filter(function(s) { return !!layout && Array.isArray(layout[s]) })
}

// The widgets the middle of the bar is laid out around, which stay where
// they are: the old layout names one (centerAnchor); the new one keeps them
// in the centred box, between centerBegin and centerEnd.
function anchoredIds(layout, centerAnchor) {
  var out = []
  if (typeof centerAnchor === "string" && centerAnchor !== "") out.push(centerAnchor)
  if (layout && (Array.isArray(layout.centerBegin) || Array.isArray(layout.centerEnd))) {
    entryIds(layout.center).forEach(function(id) {
      if (id !== "" && out.indexOf(id) === -1) out.push(id)
    })
  }
  return out
}

// Where in the layout a widget sits: { section, index }, or null.
function findEntry(layout, id) {
  var sections = layoutSections(layout)
  for (var s = 0; s < sections.length; s++) {
    var i = entryIds(layout[sections[s]]).indexOf(id)
    if (i >= 0) return { section: sections[s], index: i }
  }
  return null
}

var SECTION_ORDER = { left: 0, centerBegin: 1, center: 2, centerEnd: 3, right: 4 }

function sortFolders(list) {
  return (Array.isArray(list) ? list : []).slice().sort(function(a, b) {
    if (a.screen !== b.screen) return a.screen < b.screen ? -1 : 1
    var sa = SECTION_ORDER[a.section] !== undefined ? SECTION_ORDER[a.section] : 5
    var sb = SECTION_ORDER[b.section] !== undefined ? SECTION_ORDER[b.section] : 5
    if (sa !== sb) return sa - sb
    return a.ordinal - b.ordinal
  })
}
