import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Hyprland
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Folder.js" as F

// Folds the bar widgets beside it away behind one icon, and brings them back
// with a click. The widgets never leave the bar: the bar still builds every
// one of them with its own service, panel, IPC and keybindings, and the folder
// only hides and shows the bar's own slots for them.
//
// What it holds is where things sit: the run of widgets on the folder's inner
// side (towards the middle of the bar), up to the next folder or the end of
// the row. Drag a widget past the folder in the bar, or tick it in the
// chooser (right click), to put it away.
Panel {
  id: root
  moduleName: "auxxed.folder"
  // One IPC handler for every folder, registered by the leader below.
  ipcTarget: ""
  manageIpc: false

  readonly property var service: (bar && bar.shell && typeof bar.shell.serviceFor === "function")
    ? bar.shell.serviceFor(moduleName) : null
  readonly property bool leader: service ? service.owner === root : false

  function claim() {
    if (service && !service.owner) service.owner = root
  }

  readonly property color fg: bar ? bar.foreground : Commons.Color.foreground
  readonly property color dim: Qt.darker(fg, 1.45)
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  readonly property bool vertical: bar ? bar.vertical === true : false

  // -------------------------------------------------------------- settings

  readonly property bool hoverOpen: setting("hoverOpen", false) === true
  readonly property int autoClose: F.autoCloseSeconds(setting("autoClose", 8))
  readonly property bool showCount: setting("showCount", false) === true

  // Every folder shares one entry id, and the shell writes inline settings to
  // every entry with that id, so these are the same for all folders.
  function persist(values) {
    var entry = { id: moduleName }
    var src = settings || {}
    for (var key in src) if (key !== "id") entry[key] = src[key]
    for (var name in values) entry[name] = values[name]
    settings = entry
    if (bar && bar.shell && typeof bar.shell.updateEntryInline === "function")
      bar.shell.updateEntryInline(moduleName, entry)
  }

  // ------------------------------------------------- the bar around the folder

  // The bar's own slot for this widget, and the Row or Column it sits in.
  property Item slot: null
  property Item row: null
  property var rowIds: []
  property int rowIndex: -1
  property var memberSlots: []
  // Every slot this folder has hidden or faded, so all of them get their
  // look back when the folder goes.
  property var touched: []
  property bool destroying: false

  readonly property bool ready: slot !== null && row !== null && rowIndex >= 0
  readonly property string region: slot ? String(slot.region || "") : ""
  readonly property var barWindow: button.QsWindow.window
  readonly property string screenName: barWindow && barWindow.screen ? String(barWindow.screen.name || "") : ""
  readonly property int ordinal: {
    var layout = bar && bar.layoutConfig ? bar.layoutConfig : null
    var drawn = F.entryIds(layout ? layout[region] : null)
    var offset = F.rowOffset(drawn, rowIds)
    return offset >= 0 ? F.folderOrdinal(drawn, offset + rowIndex) : F.folderOrdinal(rowIds, rowIndex)
  }
  // A screen Qt cannot name (offscreen, a mirror) still gets a key.
  readonly property string key: ready ? F.stateKey(screenName !== "" ? screenName : "screen", region, ordinal) : ""
  readonly property var memberIds: memberSlots.map(function(s) { return String(s.moduleName || "") })
  readonly property var memberNames: memberSlots.map(function(s) { return F.displayName(root.slotMeta(s), s.moduleName) })

  // A widget's manifest entry, for its name. The bar used to keep it on the
  // slot; since the widget pool it is on the slot's host.
  function slotMeta(s) {
    if (!s) return null
    if (s.registryMetadata) return s.registryMetadata
    var host = "host" in s ? s.host : null
    return host && host.registryMetadata ? host.registryMetadata : null
  }

  // The bar builds this widget inside a Loader inside its slot. The slot is
  // the item whose activeItem is this widget.
  function findSlot() {
    var p = root.parent
    for (var depth = 0; p && depth < 6; depth++) {
      if ("moduleName" in p && "activeItem" in p && "region" in p && "entry" in p && p.activeItem === root) return p
      p = p.parent
    }
    return null
  }

  function rowSlots() {
    var out = []
    if (!row) return out
    var kids = row.children
    for (var i = 0; i < kids.length; i++) {
      var c = kids[i]
      if (c && "moduleName" in c && "activeItem" in c && "entry" in c) out.push(c)
    }
    return out
  }

  function attach() {
    if (destroying) return
    var s = findSlot()
    var r = s ? s.parent : null
    if (s !== slot) slot = s
    if (r !== row) {
      detachHover()
      row = r
      attachHover()
    }
    if (!slot && attachRetry.count < 40) attachRetry.restart()
    refresh()
  }

  Timer {
    id: attachRetry
    property int count: 0
    interval: 250
    onTriggered: {
      if (!root || root.destroying) return
      count++
      root.attach()
    }
  }

  function refresh() {
    if (destroying) return
    var slots = rowSlots()
    var index = slot ? slots.indexOf(slot) : -1
    if (index < 0) {
      rowIds = []
      rowIndex = -1
      setMembers([])
      return
    }
    var ids = slots.map(function(s) { return String(s.moduleName || "") })
    var range = F.memberRange(ids, index, region)
    rowIds = ids
    rowIndex = index
    setMembers(slots.slice(range.start, range.end))
  }

  function setMembers(next) {
    for (var i = 0; i < memberSlots.length; i++)
      if (next.indexOf(memberSlots[i]) === -1) giveBack(memberSlots[i])
    memberSlots = next
    var known = touched.slice()
    for (var j = 0; j < next.length; j++) if (known.indexOf(next[j]) === -1) known.push(next[j])
    touched = known
    paint()
  }

  function giveBack(s) {
    try {
      if (!s) return
      s.visible = true
      s.opacity = 1
    } catch (e) {
    }
  }

  // Hidden slots take no room: the bar's Row and Column skip invisible
  // children. Opening fades them in from the one next to the folder outwards.
  function paint() {
    var shown = expanded || reveal > 0
    var n = memberSlots.length
    var after = F.side(region) === "after"
    for (var i = 0; i < n; i++) {
      var s = memberSlots[i]
      if (!s) continue
      try {
        if (shown) {
          if (!s.visible) s.visible = true
          s.opacity = F.revealOpacity(reveal, after ? i : n - 1 - i, n)
        } else {
          if (s.visible) s.visible = false
          if (s.opacity !== 1) s.opacity = 1
        }
      } catch (e) {
      }
    }
  }

  Connections {
    target: root.row
    function onChildrenChanged() { root.refresh() }
  }

  onParentChanged: Qt.callLater(function() { if (root && !root.destroying) root.attach() })
  onKeyChanged: restore()

  // ------------------------------------------------------- open and closed

  property bool expanded: false
  // Opened only because a hidden widget's panel opened (a keybinding or IPC);
  // it folds away again once that panel closes.
  property bool peeking: false
  property real reveal: 0
  property bool restored: false

  onRevealChanged: paint()
  onExpandedChanged: {
    paint()
    if (service && key !== "") service.setOpen(key, expanded && !peeking)
    scheduleClose()
  }

  NumberAnimation {
    id: revealAnim
    target: root
    property: "reveal"
    duration: Style.duration(260)
    easing.type: Easing.OutCubic
  }

  function setExpanded(open, animated) {
    revealAnim.stop()
    if (!open) peeking = false
    expanded = open
    if (animated === false) {
      reveal = open ? 1 : 0
    } else {
      revealAnim.to = open ? 1 : 0
      revealAnim.start()
    }
  }

  function openFolder() {
    peeking = false
    if (!expanded) setExpanded(true, true)
    else if (service && key !== "") service.setOpen(key, true)
  }

  function closeFolder() {
    if (expanded) setExpanded(false, true)
  }

  function toggleFolder() {
    if (expanded && !peeking) closeFolder()
    else openFolder()
  }

  // Back after the bar rebuilt (a move, a drag, a plugin reload): open if it
  // was, and the chooser if a move from it is what rebuilt the bar.
  function restore() {
    if (restored || key === "" || !service) return
    restored = true
    if (service.isOpen(key)) setExpanded(true, false)
    if (service.takeReopen(key)) Qt.callLater(function() { if (root && !root.destroying) root.open() })
  }

  // A hidden widget whose panel opens (its keybinding, `omarchy-shell <id>
  // open`) shows itself, so the panel sits under it. Asked of the slot and
  // of the widget: the bar marks the slot whose widget owns the open popout,
  // and a panel widget says so itself with `opened`.
  readonly property bool memberPanelOpen: {
    var list = memberSlots
    for (var i = 0; i < list.length; i++) {
      var s = list[i]
      if (!s) continue
      if (s.panelOpen === true) return true
      var item = s.activeItem
      if (item && typeof item.open === "function" && typeof item.close === "function" && item.opened === true) return true
    }
    return false
  }

  onMemberPanelOpenChanged: {
    if (memberPanelOpen) {
      if (!expanded) {
        peeking = true
        setExpanded(true, false)
        if (row && typeof row.forceLayout === "function") row.forceLayout()
      }
    } else {
      scheduleClose()
    }
  }

  // -------------------------------------------------- folding away by itself

  Component {
    id: rowHoverComponent
    HoverHandler { }
  }

  property var rowHover: null
  readonly property bool rowHovered: rowHover ? rowHover.hovered === true : false
  readonly property bool buttonHovered: button.tooltipHovered
  readonly property bool holding: opened || memberPanelOpen || rowHovered || buttonHovered
  readonly property int closeDelay: peeking ? F.HOVER_CLOSE_MS : F.closeDelayMs(hoverOpen, autoClose)

  // Watching the whole row rather than each widget: a pointer anywhere along
  // it is still using the folder.
  function attachHover() {
    if (!row || rowHover) return
    rowHover = rowHoverComponent.createObject(row, { parent: row })
  }

  function detachHover() {
    if (rowHover) {
      try { rowHover.destroy() } catch (e) {}
      rowHover = null
    }
  }

  function scheduleClose() {
    if (!expanded || holding || closeDelay <= 0) {
      closeTimer.stop()
      return
    }
    closeTimer.interval = closeDelay
    closeTimer.restart()
  }

  onHoldingChanged: scheduleClose()
  onCloseDelayChanged: scheduleClose()

  Timer {
    id: closeTimer
    onTriggered: if (root && !root.destroying && root.expanded && !root.holding) root.setExpanded(false, true)
  }

  onButtonHoveredChanged: {
    if (buttonHovered && hoverOpen && !expanded) hoverOpenTimer.restart()
    else hoverOpenTimer.stop()
  }

  Timer {
    id: hoverOpenTimer
    interval: 160
    onTriggered: if (root && !root.destroying && root.hoverOpen && root.buttonHovered && !root.expanded) root.openFolder()
  }

  // ------------------------------------------------------------ the chooser

  property string toast: ""
  function say(text) {
    toast = F.plain(text, 140)
    toastTimer.restart()
  }

  Timer {
    id: toastTimer
    interval: 4000
    onTriggered: if (root) root.toast = ""
  }

  readonly property bool busy: service ? service.moving === true : false
  property int cursorIndex: -1
  property bool keyboardNav: false
  property var choices: []
  readonly property var insideChoices: choices.filter(function(c) { return c.inside })
  readonly property var outsideChoices: choices.filter(function(c) { return !c.inside })
  // The keyboard walks the folder's widgets first, then the rest.
  readonly property var navChoices: insideChoices.concat(outsideChoices)

  // Names come from the bar's own slots, which carry each widget's manifest
  // name; ids are the fallback.
  function slotNames() {
    var names = ({})
    var top = slot
    while (top && top.parent) top = top.parent
    var stack = top ? [top] : []
    var seen = 0
    while (stack.length > 0 && seen < 4000) {
      var item = stack.pop()
      seen++
      if (item && "moduleName" in item && "activeItem" in item && ("registryMetadata" in item || "host" in item)) {
        var id = String(item.moduleName || "")
        if (id !== "" && names[id] === undefined) names[id] = F.displayName(root.slotMeta(item), id)
        continue
      }
      var kids = item ? item.children : null
      if (kids) for (var i = 0; i < kids.length; i++) stack.push(kids[i])
    }
    return names
  }

  function rawLayout() {
    var config = bar && bar.shell ? bar.shell.barConfig : null
    return config && config.layout ? config.layout : null
  }

  // The widgets pinned to the middle of the bar (the clock); the bar lays
  // the centre out around them, so they stay where they are.
  function anchored() {
    var config = bar && bar.shell ? bar.shell.barConfig : null
    return F.anchoredIds(config ? config.layout : null, config ? config.centerAnchor : "")
  }

  function buildChoices() {
    var layout = rawLayout()
    var model = ready ? F.rawModel(layout, region, ordinal) : null
    if (!model) {
      choices = []
      return
    }
    var names = slotNames()
    var fixed = anchored()
    var out = []
    var sections = F.layoutSections(layout)
    for (var s = 0; s < sections.length; s++) {
      var ids = F.entryIds(layout[sections[s]])
      for (var i = 0; i < ids.length; i++) {
        var id = ids[i]
        if (id === "" || F.isFolder(id) || fixed.indexOf(id) !== -1) continue
        out.push({
          id: id,
          name: names[id] || F.prettyId(id),
          section: sections[s],
          index: i,
          inside: sections[s] === region && F.inRange(model.range, i)
        })
      }
    }
    // The folder's own widgets in the order it opens them.
    var inside = out.filter(function(c) { return c.inside })
    if (F.side(region) === "before") inside.reverse()
    choices = inside.concat(out.filter(function(c) { return !c.inside }))
    if (cursorIndex >= navChoices.length) cursorIndex = navChoices.length - 1
  }

  function tuckAt(section, index, id) {
    var model = ready ? F.rawModel(rawLayout(), region, ordinal) : null
    if (!model) return "this folder cannot read the bar's layout"
    var p = F.tuckPlacement(region, model.range, model.folderIndex, section, index)
    if (!p) return "already in the folder"
    if (!service || !service.move(key, id, p, opened)) return "busy with another move"
    return ""
  }

  function untuckAt(index, id) {
    var model = ready ? F.rawModel(rawLayout(), region, ordinal) : null
    if (!model) return "this folder cannot read the bar's layout"
    var p = F.untuckPlacement(region, model.range, model.folderIndex, index)
    if (!p) return "not in the folder"
    if (!service || !service.move(key, id, p, opened)) return "busy with another move"
    return ""
  }

  function choose(c) {
    if (!c || busy) return
    var error = c.inside ? untuckAt(c.index, c.id) : tuckAt(c.section, c.index, c.id)
    if (error !== "") say(error)
  }

  function moveCursor(dy) {
    var n = navChoices.length
    if (n === 0) return
    keyboardNav = true
    cursorIndex = cursorIndex < 0 ? (dy > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, cursorIndex + dy))
    Qt.callLater(showCursor)
  }

  function showCursor() {
    if (!root || root.destroying || !panelFlick || !column || cursorIndex < 0) return
    var inCount = insideChoices.length
    var item = cursorIndex < inCount
      ? (insideRepeater ? insideRepeater.itemAt(cursorIndex) : null)
      : (outsideRepeater ? outsideRepeater.itemAt(cursorIndex - inCount) : null)
    if (!item) return
    var top = item.mapToItem(column, 0, 0).y
    var bottom = top + item.height
    if (top < panelFlick.contentY) panelFlick.contentY = Math.max(0, top - Style.space(8))
    else if (bottom > panelFlick.contentY + panelFlick.height)
      panelFlick.contentY = Math.min(Math.max(0, panelFlick.contentHeight - panelFlick.height), bottom - panelFlick.height + Style.space(8))
  }

  onOpenedChanged: {
    if (opened) {
      buildChoices()
      keyboardNav = false
      cursorIndex = -1
    }
    scheduleClose()
  }

  Connections {
    target: root.bar
    ignoreUnknownSignals: true
    function onLayoutConfigChanged() { if (root.opened) root.buildChoices() }
  }

  Connections {
    target: root.service
    ignoreUnknownSignals: true
    function onOwnerChanged() { Qt.callLater(function() { if (root && !root.destroying) root.claim() }) }
    function onMoveDone(key, id, ok, message) {
      if (key === root.key && !ok) root.say("Could not move " + F.prettyId(id) + ": " + message)
    }
  }

  // ------------------------------------------------------------------- IPC

  function describe() {
    return {
      screen: screenName,
      section: region,
      ordinal: ordinal,
      open: expanded,
      widgets: memberIds
    }
  }

  function liveFolders() {
    var list = service ? service.folders : []
    return list.filter(function(f) { return f && f.ready === true })
  }

  function focusedFolders() {
    var monitor = Hyprland.focusedMonitor
    var name = monitor ? String(monitor.name || "") : ""
    var all = liveFolders()
    var here = all.filter(function(f) { return f.screenName === name })
    return here.length > 0 ? here : all
  }

  function sortedFolders(list) {
    var rows = list.map(function(f) {
      var d = f.describe()
      d.folder = f
      return d
    })
    return F.sortFolders(rows)
  }

  function ipcSet(action) {
    var list = focusedFolders()
    if (list.length === 0) return "no folder on the bar"
    var anyOpen = list.some(function(f) { return f.expanded && !f.peeking })
    var open = action === "open" || (action === "toggle" && !anyOpen)
    for (var i = 0; i < list.length; i++) {
      if (open) list[i].openFolder()
      else list[i].closeFolder()
    }
    return open ? "open" : "closed"
  }

  function ipcTuck(id) {
    if (!F.validId(id)) return "not a widget id"
    if (F.isFolder(id)) return "a folder cannot go in a folder"
    if (anchored().indexOf(id) !== -1) return id + " anchors the middle of the bar and stays there"
    var at = F.findEntry(rawLayout(), id)
    if (!at) return id + " is not on the bar"
    var pick = F.pickTuckFolder(sortedFolders(focusedFolders()), at.section)
    if (!pick) return "no folder on the bar"
    var error = pick.folder.tuckAt(at.section, at.index, id)
    return error !== "" ? error : "putting " + id + " away"
  }

  function ipcUntuck(id) {
    if (!F.validId(id)) return "not a widget id"
    var list = sortedFolders(focusedFolders())
    for (var i = 0; i < list.length; i++) {
      var f = list[i].folder
      var model = F.rawModel(f.rawLayout(), f.region, f.ordinal)
      if (!model) continue
      var index = model.ids.indexOf(id, model.range.start)
      if (index >= 0 && index < model.range.end) {
        var error = f.untuckAt(index, id)
        return error !== "" ? error : "bringing " + id + " back"
      }
    }
    return id + " is in no folder"
  }

  Loader {
    active: root.leader
    sourceComponent: IpcHandler {
      target: "folder"

      function open(): string { return root.ipcSet("open") }
      function close(): string { return root.ipcSet("close") }
      function toggle(): string { return root.ipcSet("toggle") }
      function status(): string {
        return JSON.stringify(root.sortedFolders(root.liveFolders()).map(function(d) {
          return { screen: d.screen, section: d.section, ordinal: d.ordinal, open: d.open, widgets: d.widgets }
        }))
      }
      // The chooser of the first folder on the focused monitor.
      function manage(): string {
        var list = root.sortedFolders(root.focusedFolders())
        if (list.length === 0) return "no folder on the bar"
        list[0].folder.open()
        return "ok"
      }
      function tuck(id: string): string { return root.ipcTuck(id) }
      function untuck(id: string): string { return root.ipcUntuck(id) }
    }
  }

  Component.onCompleted: {
    if (service) service.register(root)
    claim()
    Qt.callLater(function() { if (root && !root.destroying) root.attach() })
  }

  Component.onDestruction: {
    destroying = true
    revealAnim.stop()
    for (var i = 0; i < touched.length; i++) giveBack(touched[i])
    detachHover()
    if (service) {
      service.unregister(root)
      if (service.owner === root) service.owner = null
    }
  }

  onServiceChanged: {
    if (service) service.register(root)
    claim()
    restore()
  }

  // ------------------------------------------------------------- bar button

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: F.barText(root.expanded, root.memberSlots.length, root.showCount && !root.vertical)
    tooltipText: F.tooltip(root.memberNames, root.expanded && !root.peeking, root.ready)
    useActiveColor: true
    activeColor: Commons.Color.accent
    active: root.expanded && !root.peeking
    dimmed: !root.ready
    onPressed: function(b) {
      if (b === Qt.RightButton) root.toggle()
      else root.toggleFolder()
    }
  }

  // ------------------------------------------------------------------ panel

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: keyCatcher
    contentWidth: panel.fittedContentWidth(Style.space(400))
    contentHeight: panel.fittedContentHeight(column.implicitHeight, Style.space(660))

    PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      onMoveRequested: function(dx, dy) { if (dy !== 0) root.moveCursor(dy) }
      onActivateRequested: if (root.cursorIndex >= 0) root.choose(root.navChoices[root.cursorIndex])
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(t) {
        var k = t.toLowerCase()
        if (k === "o") root.toggleFolder()
        else if (k === "h") root.persist({ hoverOpen: !root.hoverOpen })
        else if (k === "c") root.persist({ showCount: !root.showCount })
      }

      Flickable {
        id: panelFlick
        anchors.fill: parent
        contentWidth: width
        contentHeight: column.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        flickableDirection: Flickable.VerticalFlick
        interactive: contentHeight > height
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

        Column {
          id: column
          width: panelFlick.width
          spacing: Style.space(12)

          // ---------------------------------------------------------- hero
          Item {
            width: parent.width
            implicitHeight: Math.max(heroIcon.implicitHeight, heroLabels.implicitHeight, openSwitch.implicitHeight)

            Text {
              id: heroIcon
              textFormat: Text.PlainText
              anchors.left: parent.left
              anchors.verticalCenter: parent.verticalCenter
              text: root.expanded ? F.GLYPH.open : F.GLYPH.closed
              color: root.expanded ? Commons.Color.accent : root.fg
              font.family: root.fontFamily
              font.pixelSize: Style.font.display + Style.space(4)
              Behavior on color { ColorAnimation { duration: Style.duration(180) } }
            }

            ToggleSwitch {
              id: openSwitch
              checked: root.expanded && !root.peeking
              foreground: root.fg
              accent: Commons.Color.accent
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              onToggled: root.toggleFolder()

              PanelToolTip {
                visible: openSwitch.containsMouse
                text: root.expanded ? "Fold them away (O)" : "Show them in the bar (O)"
                fontFamily: root.fontFamily
              }
            }

            Column {
              id: heroLabels
              anchors.left: heroIcon.right
              anchors.leftMargin: Style.space(14)
              anchors.right: openSwitch.left
              anchors.rightMargin: Style.space(12)
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(3)

              Text {
                width: parent.width
                textFormat: Text.PlainText
                text: "Folder"
                color: root.fg
                font.family: root.fontFamily
                font.pixelSize: Style.font.title
                font.weight: Font.DemiBold
                elide: Text.ElideRight
              }

              Text {
                width: parent.width
                textFormat: Text.PlainText
                text: root.ready
                  ? F.countText(root.memberSlots.length) + " put away · " + F.sectionLabel(root.region, root.vertical) + " of the bar"
                  : "This bar is not one the folder knows how to tidy"
                color: root.dim
                font.family: root.fontFamily
                font.pixelSize: Style.font.caption
                elide: Text.ElideRight
              }
            }
          }

          PanelSeparator { foreground: root.fg }

          // ------------------------------------------------- the folder's own
          PanelSectionHeader {
            text: "IN THIS FOLDER"
            foreground: root.fg
            fontFamily: root.fontFamily
          }

          Text {
            visible: root.insideChoices.length === 0
            width: parent.width
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            text: "Nothing yet. Tick a widget below, or drag one past the folder in the bar."
            color: root.dim
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
          }

          Column {
            width: parent.width
            spacing: Style.space(2)

            Repeater {
              id: insideRepeater
              model: root.insideChoices
              ChoiceRow {
                required property var modelData
                required property int index
                choice: modelData
                navIndex: index
              }
            }
          }

          // ------------------------------------------------- everything else
          PanelSectionHeader {
            visible: root.outsideChoices.length > 0
            text: "ON THE BAR"
            foreground: root.fg
            fontFamily: root.fontFamily
          }

          Column {
            width: parent.width
            spacing: Style.space(2)

            Repeater {
              id: outsideRepeater
              model: root.outsideChoices
              ChoiceRow {
                required property var modelData
                required property int index
                choice: modelData
                navIndex: root.insideChoices.length + index
              }
            }
          }

          Text {
            visible: root.toast !== ""
            width: parent.width
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            text: root.toast
            color: bar ? bar.urgent : Commons.Color.urgent
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
          }

          PanelSeparator { foreground: root.fg }

          // ---------------------------------------------------------- settings
          PanelSectionHeader {
            text: "SETTINGS"
            foreground: root.fg
            fontFamily: root.fontFamily
          }

          OptionToggle {
            label: "Open on hover"
            description: "Opens when the pointer rests on the folder and folds away soon after it leaves the row (H)"
            checked: root.hoverOpen
            onClicked: root.persist({ hoverOpen: !root.hoverOpen })
          }

          Column {
            width: parent.width
            spacing: Style.space(6)
            visible: !root.hoverOpen

            Text {
              width: parent.width
              textFormat: Text.PlainText
              text: "Fold away by itself"
              color: root.fg
              font.family: root.fontFamily
              font.pixelSize: Style.font.body
            }

            Text {
              width: parent.width
              textFormat: Text.PlainText
              wrapMode: Text.WordWrap
              text: "Once the pointer has left the folder's row. Never while one of its panels is open."
              color: root.dim
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
            }

            ButtonGroup {
              options: F.CLOSE_CHOICES
              value: F.closeChoice(root.autoClose)
              foreground: root.fg
              fontFamily: root.fontFamily
              fontSize: Style.font.bodySmall
              focusable: false
              onChanged: function(value) { root.persist({ autoClose: Number(value) }) }
            }
          }

          OptionToggle {
            label: "Count on the icon"
            description: "How many widgets are put away, beside the closed folder (C)"
            checked: root.showCount
            onClicked: root.persist({ showCount: !root.showCount })
          }

          Text {
            width: parent.width
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            text: "Left click opens and folds · ↑↓ and Enter move widgets in and out · O opens · Tab next panel · Esc closes"
            color: root.dim
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
          }
        }
      }
    }
  }

  component OptionToggle: Toggle {
    width: parent ? parent.width : implicitWidth
    foreground: root.fg
    accent: Commons.Color.accent
    fontFamily: root.fontFamily
    titleSize: Style.font.body
  }

  // One widget in the chooser: a tick when it is in the folder, its name,
  // and where on the bar it sits. A click moves it in or out.
  component ChoiceRow: Item {
    id: choiceRow

    property var choice: null
    property int navIndex: -1
    readonly property bool inside: choice ? choice.inside === true : false
    readonly property bool cursor: root.keyboardNav && root.cursorIndex === navIndex
    readonly property bool hot: cursor || choiceMouse.containsMouse

    width: parent ? parent.width : 0
    implicitHeight: Math.max(Style.space(30), choiceName.implicitHeight + Style.space(12))
    opacity: root.busy ? 0.55 : 1

    Rectangle {
      anchors.fill: parent
      radius: Style.cornerRadius > 0 ? Style.space(6) : 0
      color: choiceRow.hot ? Qt.rgba(root.fg.r, root.fg.g, root.fg.b, 0.08) : "transparent"
      border.width: choiceRow.cursor ? 1 : 0
      border.color: Commons.Color.accent
    }

    Text {
      id: choiceMark
      textFormat: Text.PlainText
      anchors.left: parent.left
      anchors.leftMargin: Style.space(8)
      anchors.verticalCenter: parent.verticalCenter
      text: choiceRow.inside ? F.GLYPH.inside : F.GLYPH.outside
      color: choiceRow.inside ? Commons.Color.accent : root.dim
      font.family: root.fontFamily
      font.pixelSize: Style.font.title
    }

    Text {
      id: choiceName
      textFormat: Text.PlainText
      anchors.left: choiceMark.right
      anchors.leftMargin: Style.space(10)
      anchors.right: choiceWhere.left
      anchors.rightMargin: Style.space(8)
      anchors.verticalCenter: parent.verticalCenter
      text: choiceRow.choice ? choiceRow.choice.name : ""
      color: root.fg
      font.family: root.fontFamily
      font.pixelSize: Style.font.body
      elide: Text.ElideRight
    }

    Text {
      id: choiceWhere
      textFormat: Text.PlainText
      anchors.right: parent.right
      anchors.rightMargin: Style.space(10)
      anchors.verticalCenter: parent.verticalCenter
      text: !choiceRow.choice ? "" : (choiceRow.inside
        ? (choiceRow.hot ? "bring back" : "")
        : (choiceRow.hot ? "put away" : F.sectionLabel(choiceRow.choice.section, root.vertical)))
      color: choiceRow.hot ? Commons.Color.accent : root.dim
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }

    MouseArea {
      id: choiceMouse
      anchors.fill: parent
      hoverEnabled: true
      enabled: !root.busy
      cursorShape: Qt.PointingHandCursor
      onEntered: root.keyboardNav = false
      onClicked: root.choose(choiceRow.choice)
    }
  }
}
