// Static checks on the QML. Run: node tests/test_hardening.js
const fs = require("fs")
const path = require("path")
const assert = require("assert")

const root = path.join(__dirname, "..")
const read = name => fs.readFileSync(path.join(root, name), "utf8")
const panel = read("Panel.qml")
const service = read("Service.qml")
const qml = { "Panel.qml": panel, "Service.qml": service }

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

test("every Text is plain text", () => {
  for (const [name, src] of Object.entries(qml)) {
    const blocks = src.split(/\n\s*Text \{/).slice(1)
    for (const block of blocks) {
      const body = block.slice(0, block.indexOf("\n" + block.match(/^(\s*)/)[1] + "}") + 1 || 400)
      assert.ok(/textFormat: Text\.PlainText/.test(block.slice(0, 600)), name + ": a Text without PlainText:\n" + body.slice(0, 200))
    }
  }
})

test("nothing runs through a shell", () => {
  for (const [name, src] of Object.entries(qml)) {
    assert.ok(!/["'](ba)?sh["']\s*,\s*["']-[a-z]*c/.test(src), name + " starts a shell")
    assert.ok(!/execDetached|bar\.run\(|\.run\(/.test(src), name + " runs a command line")
    assert.ok(!/\beval\(|Qt\.createQmlObject|new Function/.test(src), name + " evaluates code")
  }
})

test("the only process is the shell's own move, as an argument list", () => {
  assert.ok(!/Process \{/.test(panel), "the widget starts no process")
  const procs = service.match(/Process \{/g) || []
  assert.strictEqual(procs.length, 1)
  assert.match(service, /mover\.command = \[root\.shellCommand, "shell", "moveBarWidget", id, JSON\.stringify\(placement\)\]/)
  assert.match(service, /if \(moving \|\| !F\.validId\(id\) \|\| !placement\) return false/)
})

test("IPC ids are checked before use", () => {
  assert.match(panel, /function ipcTuck\(id\) \{\n\s+if \(!F\.validId\(id\)\) return/)
  assert.match(panel, /function ipcUntuck\(id\) \{\n\s+if \(!F\.validId\(id\)\) return/)
})

test("the folder gives back every slot it touched", () => {
  assert.match(panel, /Component\.onDestruction: \{[\s\S]*for \(var i = 0; i < touched\.length; i\+\+\) giveBack\(touched\[i\]\)/)
  assert.match(panel, /function giveBack\(s\) \{[\s\S]*s\.visible = true[\s\S]*s\.opacity = 1/)
})

test("no network, no files outside shell.json writes by the shell", () => {
  for (const [name, src] of Object.entries(qml)) {
    assert.ok(!/XMLHttpRequest|FileView|curl|wget/.test(src), name + " reaches out")
  }
})

test("no invisible or bidi characters in the sources", () => {
  const bad = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00ad]/
  for (const name of ["Folder.js", "Panel.qml", "Service.qml", "manifest.json", "README.md",
                      "tests/test_folder.js", "tests/test_hardening.js"]) {
    const lines = read(name).split("\n")
    lines.forEach((line, i) => assert.ok(!bad.test(line), name + ":" + (i + 1) + " has an invisible character"))
  }
})

test("animations honor Style.duration and no bare Color.x or rich text appears", () => {
  for (const [name, src] of Object.entries(qml)) {
    for (const bad of ["Text.RichText", "Text.StyledText", "Text.MarkdownText", "Text.AutoText"])
      assert.strictEqual(src.indexOf(bad), -1, name + " has " + bad)
    assert.ok(!/(?<![\w.])Color\.[a-z]/.test(src), name + " has bare Color.x")
    assert.ok(!/\bduration:\s*\d+/.test(src), name + " has bare numeric animation duration")
  }
})

console.log(passed + " tests passed")
