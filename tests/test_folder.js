// Tests for Folder.js. Run: node tests/test_folder.js
const fs = require("fs")
const path = require("path")
const assert = require("assert")

const src = fs.readFileSync(path.join(__dirname, "..", "Folder.js"), "utf8").replace(/^\.pragma library\s*/, "")
const exported = "return {" + [...src.matchAll(/^(?:function|var) (\w+)/gm)].map(m => m[1]).join(",") + "}"
const F = new Function(src + "\n" + exported)()

let passed = 0
function test(name, fn) {
  try {
    fn()
    passed++
  } catch (e) {
    console.error("FAIL " + name)
    throw e
  }
}

const FOLDER = F.FOLDER_ID

// The shell's own move (services/PluginRegistry.qml moveBarEntry): check the
// id at fromIndex, take it out, then insert at the placement's index.
function moveBarEntry(layout, id, p) {
  const from = layout[p.fromSection]
  if (from[p.fromIndex] !== id) throw new Error("widget at " + p.fromSection + "[" + p.fromIndex + "] is not " + id)
  from.splice(p.fromIndex, 1)
  const to = layout[p.section]
  const index = Math.max(0, Math.min(p.index, to.length))
  to.splice(index, 0, id)
}

function membersOf(ids, region, ordinal) {
  let seen = -1
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] !== FOLDER) continue
    seen++
    if (seen === ordinal) {
      const r = F.memberRange(ids, i, region)
      return { index: i, range: r, ids: ids.slice(r.start, r.end) }
    }
  }
  return null
}

test("side folds towards the middle of the bar", () => {
  assert.strictEqual(F.side("left"), "after")
  assert.strictEqual(F.side("center"), "after")
  assert.strictEqual(F.side("right"), "before")
})

test("memberRange stops at the next folder or the end of the row", () => {
  const left = ["menu", FOLDER, "a", "b", FOLDER, "c"]
  assert.deepStrictEqual(F.memberRange(left, 1, "left"), { start: 2, end: 4 })
  assert.deepStrictEqual(F.memberRange(left, 4, "left"), { start: 5, end: 6 })
  const right = ["a", "b", FOLDER, "c", FOLDER, "net"]
  assert.deepStrictEqual(F.memberRange(right, 2, "right"), { start: 0, end: 2 })
  assert.deepStrictEqual(F.memberRange(right, 4, "right"), { start: 3, end: 4 })
  assert.deepStrictEqual(F.memberRange(["x", FOLDER], 1, "left"), { start: 2, end: 2 })
  assert.deepStrictEqual(F.memberRange([FOLDER, "x"], 0, "right"), { start: 0, end: 0 })
  assert.deepStrictEqual(F.memberRange(["x"], 5, "left"), { start: 0, end: 0 })
  assert.deepStrictEqual(F.memberRange(null, 0, "left"), { start: 0, end: 0 })
})

test("rowOffset finds a row inside its section", () => {
  const center = ["weather", FOLDER, "keys", "update", "clock", "media"]
  assert.strictEqual(F.rowOffset(center, ["weather", FOLDER, "keys", "update"]), 0)
  assert.strictEqual(F.rowOffset(center, ["media"]), 5)
  assert.strictEqual(F.rowOffset(center, ["keys", "media"]), -1)
  assert.strictEqual(F.rowOffset(center, []), -1)
  assert.strictEqual(F.rowOffset(["a"], ["a", "b"]), -1)
})

test("tuck puts a widget at the far end of the folder, from either side", () => {
  const layout = { left: ["menu", "ws", FOLDER, "net", "markets", "ports"], center: [], right: [] }
  let m = membersOf(layout.left, "left", 0)
  const p = F.tuckPlacement("left", m.range, m.index, "left", 1)
  assert.deepStrictEqual(p, { section: "left", index: 5, fromSection: "left", fromIndex: 1 })
  moveBarEntry(layout, "ws", p)
  assert.deepStrictEqual(layout.left, ["menu", FOLDER, "net", "markets", "ports", "ws"])

  const right = { left: [], center: [], right: ["tray", "storage", FOLDER, "audio", "network"] }
  m = membersOf(right.right, "right", 0)
  const q = F.tuckPlacement("right", m.range, m.index, "right", 4)
  moveBarEntry(right, "network", q)
  assert.deepStrictEqual(right.right, ["network", "tray", "storage", FOLDER, "audio"])
})

test("tuck across sections and refusals", () => {
  const layout = { left: ["menu", FOLDER, "net"], center: ["clock"], right: ["audio", "power"] }
  let m = membersOf(layout.left, "left", 0)
  moveBarEntry(layout, "power", F.tuckPlacement("left", m.range, m.index, "right", 1))
  assert.deepStrictEqual(layout.left, ["menu", FOLDER, "net", "power"])
  assert.deepStrictEqual(layout.right, ["audio"])
  m = membersOf(layout.left, "left", 0)
  assert.strictEqual(F.tuckPlacement("left", m.range, m.index, "left", 2), null, "already inside")
  assert.strictEqual(F.tuckPlacement("left", m.range, m.index, "left", 1), null, "the folder itself")
  assert.strictEqual(F.tuckPlacement("left", null, 1, "left", 0), null)
})

test("untuck lands right beside the folder on its outer side", () => {
  const layout = { left: ["menu", FOLDER, "net", "markets"], center: [], right: ["a", "b", FOLDER, "net2"] }
  let m = membersOf(layout.left, "left", 0)
  moveBarEntry(layout, "markets", F.untuckPlacement("left", m.range, m.index, 3))
  assert.deepStrictEqual(layout.left, ["menu", "markets", FOLDER, "net"])
  m = membersOf(layout.right, "right", 0)
  moveBarEntry(layout, "a", F.untuckPlacement("right", m.range, m.index, 0))
  assert.deepStrictEqual(layout.right, ["b", FOLDER, "a", "net2"])
  assert.strictEqual(F.untuckPlacement("left", { start: 2, end: 3 }, 1, 0), null, "not a member")
})

test("random layouts: every tuck lands inside, every untuck outside, nothing else moves", () => {
  let seed = 7
  const rand = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  for (let round = 0; round < 3000; round++) {
    const sections = ["left", "center", "right"]
    const layout = { left: [], center: [], right: [] }
    let next = 0
    for (const s of sections) {
      const n = rand(7)
      for (let i = 0; i < n; i++) layout[s].push(rand(5) === 0 ? FOLDER : "w" + next++)
    }
    const region = sections[rand(3)]
    const folders = layout[region].filter(id => id === FOLDER).length
    if (folders === 0) continue
    const ordinal = rand(folders)
    const m = membersOf(layout[region], region, ordinal)
    const otherIds = s => layout[s].filter(id => id !== FOLDER)

    // Pick any widget on the bar.
    const all = []
    for (const s of sections) layout[s].forEach((id, i) => { if (id !== FOLDER) all.push({ s, i, id }) })
    if (all.length === 0) continue
    const pick = all[rand(all.length)]
    const inside = pick.s === region && pick.i >= m.range.start && pick.i < m.range.end
    const before = JSON.stringify(sections.map(s => otherIds(s).filter(id => id !== pick.id)))
    const p = inside
      ? F.untuckPlacement(region, m.range, m.index, pick.i)
      : F.tuckPlacement(region, m.range, m.index, pick.s, pick.i)
    assert.ok(p, "a placement for " + JSON.stringify(pick))
    moveBarEntry(layout, pick.id, p)
    const after = membersOf(layout[region], region, ordinal)
    assert.strictEqual(after.ids.includes(pick.id), !inside, JSON.stringify({ layout, pick, region, ordinal }))
    if (inside) {
      const at = layout[region].indexOf(pick.id)
      assert.strictEqual(Math.abs(at - after.index), 1, "beside the folder")
    } else {
      const far = F.side(region) === "after" ? after.ids[after.ids.length - 1] : after.ids[0]
      assert.strictEqual(far, pick.id, "at the far end")
    }
    assert.strictEqual(JSON.stringify(sections.map(s => otherIds(s).filter(id => id !== pick.id))), before,
      "only the picked widget moved")
  }
})

test("revealOpacity fades the nearest member in first and ends at 1", () => {
  assert.strictEqual(F.revealOpacity(0, 0, 5), 0)
  assert.strictEqual(F.revealOpacity(1, 4, 5), 1)
  assert.ok(F.revealOpacity(0.3, 0, 5) > F.revealOpacity(0.3, 4, 5))
  assert.strictEqual(F.revealOpacity(0.5, 0, 1), 0.5)
  assert.strictEqual(F.revealOpacity(2, 0, 3), 1)
  assert.strictEqual(F.revealOpacity(NaN, 0, 3), 0)
  for (let i = 0; i < 6; i++) {
    let last = -1
    for (let r = 0; r <= 1.0001; r += 0.05) {
      const o = F.revealOpacity(r, i, 6)
      assert.ok(o >= last && o >= 0 && o <= 1)
      last = o
    }
  }
})

test("names", () => {
  assert.strictEqual(F.prettyId("auxxed.markets"), "Markets")
  assert.strictEqual(F.prettyId("io.github.auxxed.steelseries-oled"), "Steelseries Oled")
  assert.strictEqual(F.prettyId("omarchy.keyboard-layout"), "Keyboard Layout")
  assert.strictEqual(F.prettyId(""), "Widget")
  assert.strictEqual(F.displayName({ displayName: "Dev Ports" }, "auxxed.ports"), "Dev Ports")
  assert.strictEqual(F.displayName({ displayName: "<b>x</b>" }, "a.b"), "bx/b")
  assert.strictEqual(F.displayName({ displayName: "  " }, "auxxed.ports"), "Ports")
  assert.strictEqual(F.displayName(null, "auxxed.ports"), "Ports")
  assert.strictEqual(F.sectionLabel("left", false), "Left")
  assert.strictEqual(F.sectionLabel("left", true), "Top")
  assert.strictEqual(F.sectionLabel("right", true), "Bottom")
  assert.strictEqual(F.sectionLabel("center", false), "Middle")
})

test("tooltip and bar text", () => {
  assert.match(F.tooltip([], false, true), /^Empty folder/)
  assert.match(F.tooltip(["A"], false, true), /^Folder: 1 widget\nA\nClick to open/)
  assert.match(F.tooltip(["A", "B"], true, true), /Click to fold them away/)
  assert.match(F.tooltip(["A", "B", "C", "D", "E", "F", "G", "H"], false, true), /A, B, C, D, E and 3 more/)
  assert.match(F.tooltip(["A"], false, false), /not one the folder knows/)
  assert.ok(!/[<>&]/.test(F.tooltip(["<img src=x>"], false, true)), "markup never reaches the bar's tooltip")
  assert.strictEqual(F.barText(false, 0, true), F.GLYPH.empty)
  assert.strictEqual(F.barText(false, 3, false), F.GLYPH.closed)
  assert.strictEqual(F.barText(false, 3, true), F.GLYPH.closed + " 3")
  assert.strictEqual(F.barText(true, 3, true), F.GLYPH.open)
})

test("close delays", () => {
  assert.strictEqual(F.closeDelayMs(true, 0), F.HOVER_CLOSE_MS)
  assert.strictEqual(F.closeDelayMs(false, 8), 8000)
  assert.strictEqual(F.closeDelayMs(false, 0), 0)
  assert.strictEqual(F.closeDelayMs(false, "abc"), 0)
  assert.strictEqual(F.closeDelayMs(false, -3), 0)
  assert.strictEqual(F.closeDelayMs(false, 99999), 600000)
  assert.strictEqual(F.autoCloseSeconds("4.4"), 4)
  assert.strictEqual(F.closeChoice(8), "8")
  assert.strictEqual(F.closeChoice(0), "0")
  assert.strictEqual(F.closeChoice(15), "20")
  assert.strictEqual(F.closeChoice(5), "4")
  assert.strictEqual(F.closeChoice("junk"), "0")
  for (const c of F.CLOSE_CHOICES) assert.strictEqual(F.closeChoice(c.value), c.value)
})

test("state keys, move results, ids and folder order", () => {
  assert.strictEqual(F.stateKey("DP-3", "left", 0), "DP-3|left|0")
  assert.strictEqual(F.stateKey("DP-3", "right", "2"), "DP-3|right|2")
  assert.strictEqual(F.moveError("ok\n", 0), "")
  assert.strictEqual(F.moveError("widget at left[3] is not auxxed.ports", 1), "widget at left[3] is not auxxed.ports")
  assert.match(F.moveError("", 2), /exit 2/)
  assert.ok(F.validId("auxxed.markets"))
  assert.ok(F.validId("io.github.auxxed.steelseries-oled"))
  assert.ok(!F.validId("a b"))
  assert.ok(!F.validId("-x"))
  assert.ok(!F.validId("$(id)"))
  assert.ok(!F.validId(""))
  const folders = F.sortFolders([
    { screen: "DP-3", section: "right", ordinal: 0 },
    { screen: "DP-2", section: "right", ordinal: 0 },
    { screen: "DP-3", section: "left", ordinal: 1 },
    { screen: "DP-3", section: "left", ordinal: 0 }
  ])
  assert.deepStrictEqual(folders.map(f => f.screen + f.section + f.ordinal), ["DP-2right0", "DP-3left0", "DP-3left1", "DP-3right0"])
  assert.strictEqual(F.pickTuckFolder(folders, "left").section, "left")
  assert.strictEqual(F.pickTuckFolder(folders, "center").screen, "DP-2")
  assert.strictEqual(F.pickTuckFolder([], "left"), null)
})

test("rawModel counts folders, so the pinned tray cannot shift it", () => {
  const raw = { right: [{ id: "omarchy.agents" }, { id: "omarchy.tray" }, { id: "auxxed.downloads" }, { id: FOLDER }, { id: "omarchy.audio" }] }
  // The bar draws the tray first in the right section.
  const drawn = ["omarchy.tray", "omarchy.agents", "auxxed.downloads", FOLDER, "omarchy.audio"]
  const ordinal = F.folderOrdinal(drawn, 3)
  assert.strictEqual(ordinal, 0)
  const m = F.rawModel(raw, "right", ordinal)
  assert.strictEqual(m.folderIndex, 3)
  assert.deepStrictEqual(m.range, { start: 0, end: 3 })
  const layout = { left: [], center: [], right: F.entryIds(raw.right) }
  moveBarEntry(layout, "auxxed.downloads", F.untuckPlacement("right", m.range, m.folderIndex, 2))
  assert.deepStrictEqual(layout.right, ["omarchy.agents", "omarchy.tray", FOLDER, "auxxed.downloads", "omarchy.audio"])
  assert.strictEqual(F.rawModel(raw, "right", 1), null)
  assert.strictEqual(F.rawModel(null, "left", 0), null)
  assert.deepStrictEqual(F.entryIds(["a", { id: "b", x: 1 }, null, {}]), ["a", "b", "", ""])
  assert.strictEqual(F.nthFolderIndex(["a", FOLDER, "b", FOLDER], 1), 3)
  assert.strictEqual(F.folderOrdinal(["a", FOLDER, "b", FOLDER], 3), 1)
})

test("plain", () => {
  assert.strictEqual(F.plain("a\u202eb\u0007c<>"), "abc")
  assert.strictEqual(F.plain("Mouse & headset battery"), "Mouse and headset battery")
  assert.strictEqual(F.plain("  a \n\t b  "), "a b")
  assert.strictEqual(F.plain("x".repeat(100), 10).length, 10)
  assert.strictEqual(F.plain(null), "")
})

// The layout the shell writes since its widget pool: the middle is three lists.
const POOLED = {
  left: ["omarchy.menu", { id: FOLDER, autoClose: 8 }, "auxxed.ports", "auxxed.lights"],
  centerBegin: [{ id: "auxxed.screentime" }, { id: "auxxed.replay" }],
  center: [{ id: "omarchy.clock" }],
  centerEnd: ["omarchy.elsewhen", "auxxed.tvremote"],
  right: ["omarchy.tray", "auxxed.sysload"]
}

test("every section the layout has is walked, in reading order", () => {
  assert.deepStrictEqual(F.layoutSections(POOLED), ["left", "centerBegin", "center", "centerEnd", "right"])
  assert.deepStrictEqual(F.layoutSections({ left: [], center: [], right: [] }), ["left", "center", "right"])
  assert.deepStrictEqual(F.layoutSections({ left: [], right: "junk", tray: [] }), ["left"])
  assert.deepStrictEqual(F.layoutSections(null), [])
})

test("a widget beside the clock is found where the shell's move expects it", () => {
  assert.deepStrictEqual(F.findEntry(POOLED, "auxxed.replay"), { section: "centerBegin", index: 1 })
  assert.deepStrictEqual(F.findEntry(POOLED, "auxxed.tvremote"), { section: "centerEnd", index: 1 })
  assert.deepStrictEqual(F.findEntry(POOLED, "auxxed.sysload"), { section: "right", index: 1 })
  assert.strictEqual(F.findEntry(POOLED, "auxxed.nope"), null)
  assert.strictEqual(F.findEntry(null, "auxxed.replay"), null)
  // ...and the placement that puts it in the left folder says so.
  const model = F.rawModel(POOLED, "left", 0)
  const at = F.findEntry(POOLED, "auxxed.replay")
  assert.deepStrictEqual(F.tuckPlacement("left", model.range, model.folderIndex, at.section, at.index),
    { section: "left", index: 4, fromSection: "centerBegin", fromIndex: 1 })
})

test("what the middle of the bar is laid out around stays put", () => {
  // The new layout: whatever sits in the centred box.
  assert.deepStrictEqual(F.anchoredIds(POOLED, undefined), ["omarchy.clock"])
  // The old one named it, and its center section held ordinary widgets too.
  const old = { left: [FOLDER], center: ["a.b", "omarchy.clock", "c.d"], right: [] }
  assert.deepStrictEqual(F.anchoredIds(old, "omarchy.clock"), ["omarchy.clock"])
  assert.deepStrictEqual(F.anchoredIds(old, ""), [])
  assert.deepStrictEqual(F.anchoredIds(POOLED, "omarchy.clock"), ["omarchy.clock"])
  assert.deepStrictEqual(F.anchoredIds(null, null), [])
})

test("folders beside the clock sort between left and right", () => {
  const order = F.sortFolders([
    { screen: "DP-2", section: "right", ordinal: 0 }, { screen: "DP-2", section: "centerEnd", ordinal: 0 },
    { screen: "DP-2", section: "odd", ordinal: 0 }, { screen: "DP-2", section: "centerBegin", ordinal: 0 },
    { screen: "DP-2", section: "left", ordinal: 0 }
  ]).map(f => f.section)
  assert.deepStrictEqual(order, ["left", "centerBegin", "centerEnd", "right", "odd"])
})

console.log(passed + " tests passed")
