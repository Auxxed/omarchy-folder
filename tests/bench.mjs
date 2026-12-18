import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (src) => new Function(
  src.replace(/^\.pragma library\s*/, "") +
  "\nreturn {plain, findEntry, anchoredIds, nameList, tooltip, revealOpacity, rowOffset, closeChoice}"
)();

const oldF = load(execFileSync("git", ["show", "41c57e42bdf7:Folder.js"], { cwd: ROOT, encoding: "utf8" }));
const newF = load(fs.readFileSync(path.join(ROOT, "Folder.js"), "utf8"));

const layout = {
  left: Array.from({ length: 8 }, (_, i) => ({ id: "left.w" + i })),
  centerBegin: Array.from({ length: 6 }, (_, i) => ({ id: "cb.w" + i })),
  center: [{ id: "clock" }, { id: "media" }],
  centerEnd: Array.from({ length: 6 }, (_, i) => ({ id: "ce.w" + i })),
  right: Array.from({ length: 10 }, (_, i) => ({ id: "right.w" + i }))
};
const names = ["System Load", "Markets", "Ports", "Inbox", "qBittorrent", "Proton VPN", "Game Mode", "Printer"];

function workload(F) {
  let s = 0;
  for (let i = 0; i < 10; i++) {
    s += F.findEntry(layout, "right.w9").index;
    s += F.anchoredIds(layout, "").length;
    s += F.tooltip(names, false, true).length;
    s += F.plain("System Load", 40).length;
    s += F.revealOpacity(0.5, i % 6, 6);
  }
  return s;
}

for (let i = 0; i < 200; i++) { workload(oldF); workload(newF); }

const ITERS = 5000;
let t0 = performance.now(), sOld = 0;
for (let i = 0; i < ITERS; i++) sOld += workload(oldF);
const dtOld = performance.now() - t0;

let t1 = performance.now(), sNew = 0;
for (let i = 0; i < ITERS; i++) sNew += workload(newF);
const dtNew = performance.now() - t1;

if (Math.abs(sOld - sNew) > 1e-6) throw new Error(`Sink mismatch: ${sOld} vs ${sNew}`);
console.log(`Workload x${ITERS}: baseline=${dtOld.toFixed(2)} ms, optimized=${dtNew.toFixed(2)} ms -> ${(dtOld / dtNew).toFixed(1)}x faster`);
