.pragma library

var FOLDER_ID = "auxxed.folder"
var GLYPH = { closed: "\u{F024B}", open: "\u{F0770}", empty: "\u{F0256}", inside: "\u{F0132}", outside: "\u{F0131}" }
var MAX_NAMES = 6
var HOVER_CLOSE_MS = 700
var REVEAL_SPREAD = 0.35
var SECTIONS = ["left", "centerBegin", "center", "centerEnd", "right"]
var SECTION_ORDER = { left: 0, centerBegin: 1, center: 2, centerEnd: 3, right: 4 }
var CLOSE_CHOICES = [
  { value: "0", label: "Never", tooltip: "Stay open until the folder is clicked again" },
  { value: "4", label: "4 s", tooltip: "Fold away 4 seconds after the pointer leaves" },
  { value: "8", label: "8 s", tooltip: "Fold away 8 seconds after the pointer leaves" },
  { value: "20", label: "20 s", tooltip: "Fold away 20 seconds after the pointer leaves" }
]
var CLOSE_NUMS = [0, 4, 8, 20]

var STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff<>]/g
var AMP_RE = /\s*&\s*/g
var WS_RE = /\s+/g
var ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
var SEP_RE = /[-_]+/

function _entryId(e) {
  return typeof e === "string" ? e : (e && e.id !== undefined && e.id !== null ? String(e.id) : "")
}

function _isClean(s) {
  var len = s.length
  if (len === 0) return true
  if (s.charCodeAt(0) === 0x20 || s.charCodeAt(len - 1) === 0x20) return false
  var prevSpace = false
  for (var i = 0; i < len; i++) {
    var c = s.charCodeAt(i)
    if (c < 0x20 || c >= 0x7F || c === 0x3C || c === 0x3E || c === 0x26) return false
    if (c === 0x20) { if (prevSpace) return false; prevSpace = true } else prevSpace = false
  }
  return true
}

function plain(value, max) {
  var text = value === undefined || value === null ? "" : String(value)
  if (!_isClean(text)) {
    text = text.replace(STRIP_RE, "").replace(AMP_RE, " and ").replace(WS_RE, " ").trim()
  }
  var limit = max > 0 ? max : 80
  if (text.length <= limit) return text
  var cut = limit - 1
  if (cut > 0) {
    var last = text.charCodeAt(cut - 1)
    if (last >= 0xD800 && last <= 0xDBFF) cut -= 1
  }
  return text.slice(0, cut) + "\u2026"
}

function isFolder(id) { return String(id || "") === FOLDER_ID }
function side(region) { return region === "right" ? "before" : "after" }

function memberRange(ids, index, region) {
  var list = Array.isArray(ids) ? ids : []
  if (!(index >= 0 && index < list.length)) return { start: 0, end: 0 }
  if (region !== "right") {
    var end = index + 1
    while (end < list.length && !isFolder(list[end])) end++
    return { start: index + 1, end: end }
  }
  var start = index
  while (start > 0 && !isFolder(list[start - 1])) start--
  return { start: start, end: index }
}

function rowOffset(sectionIds, rowIds) {
  if (!Array.isArray(sectionIds) || !Array.isArray(rowIds) || rowIds.length === 0) return -1
  var rLen = rowIds.length, lim = sectionIds.length - rLen, first = rowIds[0]
  for (var o = 0; o <= lim; o++) {
    if (sectionIds[o] !== first) continue
    var k = 1
    while (k < rLen && sectionIds[o + k] === rowIds[k]) k++
    if (k === rLen) return o
  }
  return -1
}

function entryIds(entries) {
  if (!Array.isArray(entries)) return []
  var out = new Array(entries.length)
  for (var i = 0; i < entries.length; i++) out[i] = _entryId(entries[i])
  return out
}

function folderOrdinal(ids, index) {
  if (!Array.isArray(ids)) return 0
  var n = 0, lim = index < ids.length ? index : ids.length
  for (var i = 0; i < lim; i++) if (isFolder(ids[i])) n++
  return n
}

function nthFolderIndex(ids, ordinal) {
  if (!Array.isArray(ids)) return -1
  for (var i = 0, seen = -1; i < ids.length; i++) {
    if (isFolder(ids[i]) && ++seen === ordinal) return i
  }
  return -1
}

function rawModel(rawLayout, region, ordinal) {
  var ids = entryIds(rawLayout && rawLayout[region])
  var index = nthFolderIndex(ids, ordinal)
  return index < 0 ? null : { ids: ids, folderIndex: index, range: memberRange(ids, index, region) }
}

function inRange(range, index) { return !!range && index >= range.start && index < range.end }

function tuckPlacement(section, range, folderIndex, fromSection, fromIndex) {
  if (!range || fromIndex < 0 || folderIndex < 0) return null
  var after = section !== "right", index
  if (fromSection === section) {
    if (fromIndex === folderIndex || inRange(range, fromIndex)) return null
    index = after ? (fromIndex < folderIndex ? range.end - 1 : range.end)
                  : (fromIndex < range.start ? range.start - 1 : range.start)
  } else {
    index = after ? range.end : range.start
  }
  return { section: section, index: index, fromSection: fromSection, fromIndex: fromIndex }
}

function untuckPlacement(section, range, folderIndex, fromIndex) {
  return (!inRange(range, fromIndex) || folderIndex < 0)
    ? null : { section: section, index: folderIndex, fromSection: section, fromIndex: fromIndex }
}

function revealOpacity(reveal, order, count) {
  var r = Number(reveal) || 0
  if (r <= 0) return 0
  if (r >= 1) return 1
  if (!(count > 1)) return r
  var ord = order < 0 ? 0 : order >= count ? count - 1 : order
  var v = (r - (ord / (count - 1)) * REVEAL_SPREAD) / (1 - REVEAL_SPREAD)
  return v <= 0 ? 0 : v >= 1 ? 1 : v
}

function prettyId(id) {
  var s = String(id || ""), dot = s.lastIndexOf(".")
  var last = (dot >= 0 && dot + 1 < s.length) ? s.slice(dot + 1) : s
  var parts = last.split(SEP_RE), out = []
  for (var i = 0; i < parts.length; i++) if (parts[i]) out.push(parts[i].charAt(0).toUpperCase() + parts[i].slice(1))
  return out.length ? out.join(" ") : "Widget"
}

function displayName(meta, id) {
  var name = meta && typeof meta.displayName === "string" ? plain(meta.displayName, 40) : ""
  return name !== "" ? name : prettyId(id)
}

function sectionLabel(region, vertical) {
  return region === "left" ? (vertical ? "Top" : "Left") : region === "right" ? (vertical ? "Bottom" : "Right") : "Middle"
}
function countText(n) { return n === 1 ? "1 widget" : n + " widgets" }

function nameList(names) {
  if (!Array.isArray(names) || names.length === 0) return ""
  var lim = names.length <= MAX_NAMES ? names.length : MAX_NAMES - 1, out = new Array(lim)
  for (var i = 0; i < lim; i++) out[i] = plain(names[i], 40)
  return names.length <= MAX_NAMES ? out.join(", ") : out.join(", ") + " and " + (names.length - MAX_NAMES + 1) + " more"
}

function tooltip(names, open, ready) {
  if (!ready) return "Folder\nThis bar is not one the folder knows how to tidy"
  var count = Array.isArray(names) ? names.length : 0
  if (count === 0) return "Empty folder\nRight click to choose what goes in"
  return "Folder: " + countText(count) + "\n" + nameList(names) + "\n" +
    (open ? "Click to fold them away" : "Click to open") + " \u00b7 right click to choose"
}

function barText(open, count, showCount) {
  var glyph = count === 0 ? GLYPH.empty : (open ? GLYPH.open : GLYPH.closed)
  return showCount && count > 0 && !open ? glyph + " " + count : glyph
}

function autoCloseSeconds(value) {
  var n = Number(value)
  return (!isFinite(n) || n <= 0) ? 0 : Math.min(600, Math.round(n))
}

function closeChoice(value) {
  var s = autoCloseSeconds(value), best = 0, bestD = s
  for (var i = 1; i < CLOSE_NUMS.length; i++) {
    var d = Math.abs(CLOSE_NUMS[i] - s)
    if (d < bestD) { bestD = d; best = i }
  }
  return CLOSE_CHOICES[best].value
}

function closeDelayMs(hoverOpen, autoClose) {
  if (hoverOpen) return HOVER_CLOSE_MS
  var s = autoCloseSeconds(autoClose)
  return s > 0 ? s * 1000 : 0
}

function stateKey(screen, region, ordinal) {
  return String(screen || "") + "|" + String(region || "") + "|" + Math.max(0, Math.floor(Number(ordinal) || 0))
}

function moveError(stdout, exitCode) {
  var text = plain(stdout, 160)
  if (exitCode === 0 && text === "ok") return ""
  return (text === "" || text === "ok") ? "The shell did not move it (exit " + exitCode + ")" : text
}

function pickTuckFolder(folders, widgetSection) {
  if (!Array.isArray(folders) || folders.length === 0) return null
  for (var i = 0; i < folders.length; i++) if (folders[i] && folders[i].section === widgetSection) return folders[i]
  return folders[0]
}

function validId(id) { return ID_RE.test(String(id || "")) }

function layoutSections(layout) {
  if (!layout) return []
  var out = []
  for (var i = 0; i < SECTIONS.length; i++) if (Array.isArray(layout[SECTIONS[i]])) out.push(SECTIONS[i])
  return out
}

function anchoredIds(layout, centerAnchor) {
  var out = [], seen = Object.create(null)
  if (typeof centerAnchor === "string" && centerAnchor !== "") { out.push(centerAnchor); seen[centerAnchor] = true }
  if (layout && (Array.isArray(layout.centerBegin) || Array.isArray(layout.centerEnd)) && Array.isArray(layout.center)) {
    for (var i = 0; i < layout.center.length; i++) {
      var id = _entryId(layout.center[i])
      if (id !== "" && !seen[id]) { seen[id] = true; out.push(id) }
    }
  }
  return out
}

function findEntry(layout, id) {
  if (!layout) return null
  for (var s = 0; s < SECTIONS.length; s++) {
    var sec = SECTIONS[s], arr = layout[sec]
    if (!Array.isArray(arr)) continue
    for (var i = 0; i < arr.length; i++) if (_entryId(arr[i]) === id) return { section: sec, index: i }
  }
  return null
}

function sortFolders(list) {
  return (Array.isArray(list) ? list : []).slice().sort(function(a, b) {
    if (a.screen !== b.screen) return a.screen < b.screen ? -1 : 1
    var sa = SECTION_ORDER[a.section], sb = SECTION_ORDER[b.section]
    if (sa === undefined) sa = 5
    if (sb === undefined) sb = 5
    return sa !== sb ? sa - sb : a.ordinal - b.ordinal
  })
}
