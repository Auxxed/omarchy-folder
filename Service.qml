import QtQuick
import Quickshell
import Quickshell.Io
import "Folder.js" as F

// One per shell, shared by every folder on every monitor. The bar rebuilds
// every widget whenever its layout changes, and a folder's own put-away and
// bring-back change it, so what has to outlive one folder widget lives here:
// which folders are open, whose chooser comes back after a move, the move
// itself, and which folder answers IPC.
//
// At rest it does nothing at all. A move is one short omarchy-shell call.
Item {
  id: root

  property var shell: null
  property var manifest: null

  // The folder widget that answers IPC.
  property var owner: null

  // Every live folder widget, on every monitor.
  property var folders: []

  // F.stateKey -> true while that folder is open.
  property var openKeys: ({})

  // The folder whose chooser opens again once the bar has rebuilt after a
  // move: { key, until }.
  property var reopen: null

  property bool moving: false
  property string movingKey: ""
  property string movingId: ""

  signal moveDone(string key, string id, bool ok, string message)

  readonly property string shellCommand: (Quickshell.env("OMARCHY_PATH") || "/usr/share/omarchy") + "/bin/omarchy-shell"

  function register(folder) {
    if (!folder || folders.indexOf(folder) !== -1) return
    folders = folders.concat([folder])
  }

  function unregister(folder) {
    folders = folders.filter(function(f) { return f !== folder })
  }

  function isOpen(key) {
    return openKeys[key] === true
  }

  function setOpen(key, open) {
    if (!key || isOpen(key) === !!open) return
    var next = ({})
    for (var k in openKeys) if (k !== key) next[k] = true
    if (open) next[key] = true
    openKeys = next
  }

  // Once per rebuild: the folder with this key opens its chooser again.
  function takeReopen(key) {
    if (!reopen || reopen.key !== key) return false
    var due = Date.now() <= reopen.until
    reopen = null
    return due
  }

  // Hand a placement to the shell, which writes shell.json the same way a
  // drag in the bar does and checks that the widget is still where we think.
  // The bar then rebuilds and the folder that asked is gone, so the answer
  // goes out from here.
  function move(key, id, placement, reopenChooser) {
    if (moving || !F.validId(id) || !placement) return false
    moving = true
    movingKey = String(key || "")
    movingId = id
    exitCode = -1
    outText = ""
    outDone = false
    reopen = reopenChooser ? { key: movingKey, until: Date.now() + 5000 } : null
    mover.command = [root.shellCommand, "shell", "moveBarWidget", id, JSON.stringify(placement)]
    mover.running = true
    watchdog.restart()
    return true
  }

  // A shell that never answers must not leave every chooser busy.
  Timer {
    id: watchdog
    interval: 8000
    onTriggered: {
      if (!root || !root.moving) return
      mover.running = false
      root.exitCode = 124
      root.outDone = true
      root.outText = "omarchy-shell did not answer"
      root.finishMove()
    }
  }

  // Exit and the end of stdout come in either order.
  property int exitCode: -1
  property string outText: ""
  property bool outDone: false

  function finishMove() {
    if (!moving || exitCode < 0 || !outDone) return
    watchdog.stop()
    var error = F.moveError(outText, exitCode)
    var key = movingKey
    var id = movingId
    moving = false
    movingKey = ""
    movingId = ""
    if (error !== "") reopen = null
    root.moveDone(key, id, error === "", error)
  }

  Process {
    id: mover
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        if (!root) return
        root.outText = String(text || "")
        root.outDone = true
        root.finishMove()
      }
    }
    onExited: function(code) {
      if (!root) return
      root.exitCode = code
      root.finishMove()
    }
  }

  Component.onDestruction: {
    watchdog.stop()
    mover.running = false
  }
}
