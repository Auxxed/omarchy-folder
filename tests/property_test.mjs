import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "Folder.js"), "utf8").replace(/^\.pragma library\s*/, "");
const F = vm.runInNewContext(src + "\n({FOLDER_ID,GLYPH,SECTIONS,plain,isFolder,side,memberRange,rowOffset,entryIds,folderOrdinal,nthFolderIndex,rawModel,inRange,tuckPlacement,untuckPlacement,revealOpacity,prettyId,displayName,sectionLabel,countText,nameList,tooltip,barText,autoCloseSeconds,closeChoice,closeDelayMs,stateKey,moveError,pickTuckFolder,validId,layoutSections,anchoredIds,findEntry,sortFolders})");

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Simulate shell's moveBarWidget(fromSection, fromIndex -> section, index)
function applyMove(layout, p) {
  const next = {};
  for (const k of Object.keys(layout)) next[k] = layout[k].slice();
  const [item] = next[p.fromSection].splice(p.fromIndex, 1);
  next[p.section].splice(p.index, 0, item);
  return next;
}

// Bug-fix property (commit 6432727): ampersands become "and", no raw <>/invisible chars, no split surrogates
test("Bug-fix property (6432727): plain() converts & to 'and', removes <>/invisible chars, never splits surrogates", () => {
  const rng = makeRng(0x6432727);
  const parts = ["Mouse", "&", "headset", "<b>", "</b>", "\u200B", "\u202E", "\u2060", "\uFEFF", " ", "\t", "\uD83D\uDE00", "DPI"];
  for (let i = 0; i < 400; i++) {
    let raw = "";
    for (let j = 0; j < 12; j++) raw += parts[Math.floor(rng() * parts.length)];
    const lim = 2 + Math.floor(rng() * 60);
    const out = F.plain(raw, lim);
    assert.ok(out.length <= lim);
    assert.ok(!/[<>&\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(out));
    if (out.length > 0) {
      const last = out.charCodeAt(out.length - 1);
      assert.ok(!(last >= 0xD800 && last <= 0xDBFF), "unpaired high surrogate");
    }
  }
  assert.equal(F.plain("Mouse & headset battery", 80), "Mouse and headset battery");
});

// Bug-fix property (commit 7159a99): centerBegin/center/centerEnd walking & center anchoring
test("Bug-fix property (7159a99, 9945702): layoutSections, findEntry, and anchoredIds handle both 3-section and 5-section layouts", () => {
  const rng = makeRng(0x7159a99);
  for (let i = 0; i < 200; i++) {
    const modern = rng() < 0.5;
    const layout = modern
      ? { left: [{ id: "w1" }], centerBegin: [{ id: "w2" }], center: [{ id: "clock" }, { id: "media" }], centerEnd: [{ id: "w3" }], right: [{ id: "w4" }] }
      : { left: [{ id: "w1" }], center: [{ id: "clock" }, { id: "w2" }], right: [{ id: "w3" }] };
    const secs = F.layoutSections(layout);
    assert.equal(secs.length, modern ? 5 : 3);
    const anchored = F.anchoredIds(layout, modern ? "" : "clock");
    assert.ok(anchored.includes("clock"));
    if (modern) assert.ok(anchored.includes("media"));
    for (const sec of secs) {
      for (let idx = 0; idx < layout[sec].length; idx++) {
        const hit = F.findEntry(layout, layout[sec][idx].id);
        assert.deepEqual({ section: hit.section, index: hit.index }, { section: sec, index: idx });
      }
    }
  }
});

// Property: tuckPlacement & untuckPlacement round-trip & membership across 500 random multi-folder bars
test("Property: tuckPlacement always puts widget into folder's memberRange; untuckPlacement always removes it", () => {
  const rng = makeRng(0x41c57e4);
  for (let trial = 0; trial < 500; trial++) {
    const sections = ["left", "centerBegin", "centerEnd", "right"];
    const layout = {};
    let wid = 0;
    for (const s of sections) {
      const n = 1 + Math.floor(rng() * 6);
      layout[s] = [];
      for (let j = 0; j < n; j++) layout[s].push(rng() < 0.25 ? F.FOLDER_ID : "w" + (wid++));
    }
    const targetSec = sections[Math.floor(rng() * sections.length)];
    const fIdx = layout[targetSec].indexOf(F.FOLDER_ID);
    if (fIdx < 0) continue;
    const ord = F.folderOrdinal(layout[targetSec], fIdx);
    const range = F.memberRange(layout[targetSec], fIdx, targetSec);

    // Pick a random non-folder widget anywhere to tuck
    const fromSec = sections[Math.floor(rng() * sections.length)];
    const fromIdx = Math.floor(rng() * layout[fromSec].length);
    const widget = layout[fromSec][fromIdx];
    if (F.isFolder(widget)) continue;

    const p = F.tuckPlacement(targetSec, range, fIdx, fromSec, fromIdx);
    if (fromSec === targetSec && F.inRange(range, fromIdx)) {
      assert.equal(p, null);
    } else {
      assert.ok(p !== null);
      const after = applyMove(layout, p);
      const fNew = F.nthFolderIndex(after[targetSec], ord);
      const rNew = F.memberRange(after[targetSec], fNew, targetSec);
      const wNew = after[targetSec].indexOf(widget);
      assert.ok(F.inRange(rNew, wNew), `tucked widget ${widget} at ${wNew} not in [${rNew.start}, ${rNew.end})`);

      // Now untuck it -> must no longer be in THIS folder's range
      const up = F.untuckPlacement(targetSec, rNew, fNew, wNew);
      assert.ok(up !== null);
      const afterUntuck = applyMove(after, up);
      const fAfter = F.nthFolderIndex(afterUntuck[targetSec], ord);
      const rAfter = F.memberRange(afterUntuck[targetSec], fAfter, targetSec);
      const wAfter = afterUntuck[targetSec].indexOf(widget);
      assert.ok(!F.inRange(rAfter, wAfter), `untucked widget ${widget} still in [${rAfter.start}, ${rAfter.end})`);
    }
  }
});

// Bug-fix property (commit 9945702): unnamed screen still produces a valid stateKey
test("Bug-fix property (9945702): stateKey handles empty/null screen and negative/NaN ordinals", () => {
  for (const sc of ["", null, undefined, "DP-1"]) {
    for (const ord of [-5, -1, 0, 1, 2.9, NaN, "3"]) {
      const k = F.stateKey(sc, "right", ord);
      assert.equal(typeof k, "string");
      assert.equal(k.split("|").length, 3);
      assert.ok(Number(k.split("|")[2]) >= 0);
    }
  }
});
