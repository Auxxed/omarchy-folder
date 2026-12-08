# Folder for Omarchy

A folder icon in the bar that folds the widgets beside it away, and brings them
back with a click. A crowded bar becomes a few widgets you look at all day and
a folder holding the rest.

The widgets never leave the bar. The bar still builds every one of them, with
its own service, panel, IPC target, keybinding and Tab-between-panels place;
the folder only hides and shows the bar's own slots for them. So a folded-away
Markets still sends its price alerts, Screen Time still counts, and
`omarchy-shell markets open` or a panel hotkey still opens Markets, with the
folder opening around it.

## Install

You need Omarchy. The folder is a plugin for its shell bar (`omarchy-shell`,
which runs on Hyprland). Waybar does not load it.

From a terminal:

```sh
omarchy plugin add https://github.com/Auxxed/omarchy-folder.git --enable --section left
```

`omarchy plugin install` is the same command. Omarchy prints the URL and asks
you to confirm before it copies anything, because a plugin runs inside the
desktop with your user account. Yes clones the repo to
`~/.config/omarchy/plugins/auxxed.folder` and puts one folder icon on the left
of the bar, after the workspace indicators. Adding only copies the files into
place.

The icon starts empty. Right click it and tick the widgets you want put away,
or drag them onto its inner side, toward the middle of the bar.

Without `--section`, the command asks which part of the bar to use. Left is
the default. The menu does the same thing: Super + Space, then Setup, Plugins,
Add Plugin, and paste the git URL.

A second folder is another `{ "id": "auxxed.folder" }` in the bar layout in
`~/.config/omarchy/shell.json`. The shell reloads that file when you save it.
On the right, put the entry at the outer end of the section so the folder
holds the widgets before it. `omarchy plugin enable auxxed.folder --section
right` moves the icon already on the bar. It does not add a second one.

```sh
omarchy plugin update auxxed.folder
```

## What goes in a folder

Where a widget sits decides it. A folder holds the run of widgets on its
**inner side**, the side facing the middle of the bar, up to the next folder or
the end of the row:

| Section | The folder holds | It opens |
| --- | --- | --- |
| Left (top on a vertical bar) | the widgets after it | towards the middle |
| Right (bottom on a vertical bar) | the widgets before it | towards the middle |
| Middle | the widgets after it, up to the anchored clock | towards the right |

Two ways to put a widget in or take it out:

- **Drag it** past the folder in the bar, the way you reorder widgets anyway.
  Dropping a widget on the folder's inner side puts it in.
- **Right click the folder** for the chooser: every widget on the bar with a
  tick for the ones in this folder. A click puts a widget away (at the far end
  of the folder) or brings it back (right beside the folder, outside it). The
  bar rebuilds after the move and the chooser comes straight back.

Put one folder on each side of the bar if both are crowded; each holds its own
run. The widget the middle of the bar is anchored to (the clock) is never
offered, and folders do not go inside folders.

## Using it

| | |
| --- | --- |
| Left click | Open or fold away |
| Right click | The chooser |
| Pointer off the row | Folds away by itself after 8 s (or never; see Settings) |
| A hidden widget's panel opens | The folder opens at once so the panel sits under its widget, and folds away again when the panel closes |

In the chooser: ↑↓ walk the widgets, Enter moves the one under the cursor in or
out, O opens or folds the folder, H turns open-on-hover on or off, C the count,
Tab goes to the next panel, Esc closes.

Opening fades the widgets in from the one next to the folder outwards. The
folder's glyph turns the accent colour while it is open, and shows an empty
folder when it holds nothing.

## Settings

In the chooser, or on the widget's entry in `shell.json`:

| Key | Default | |
| --- | --- | --- |
| `hoverOpen` | `false` | Open when the pointer rests on the folder; fold away 0.7 s after it leaves the row |
| `autoClose` | `8` | Seconds after the pointer leaves the folder's row before it folds away by itself; `0` stays open until clicked. Never while one of its panels or the chooser is open |
| `showCount` | `false` | How many widgets are put away, beside the closed folder |

The shell writes inline settings to every entry with the same id, so all
folders share these.

## IPC

```sh
omarchy-shell folder open | close | toggle   # the folders on the focused monitor
omarchy-shell folder manage                  # the chooser of the first folder there
omarchy-shell folder status                  # JSON: screen, section, open, widgets per folder
omarchy-shell folder tuck <widget-id>        # put away: into a folder in its own section, else the first
omarchy-shell folder untuck <widget-id>      # bring back beside its folder
```

`tuck` and `untuck` take a plain widget id such as `auxxed.markets`. A good
binding is `SUPER+ALT+F → omarchy-shell folder toggle` (not added for you).

## How it works

Plugin widgets get a narrow bar API: they cannot build another plugin's
widget with that widget's own service, and a folder that hosts copies of
widgets loses their services, their panel hotkeys and their place in the
bar's panel order. So this folder hosts nothing.

- **Finding the run.** The bar builds each widget in a slot (`ModuleSlot` in
  `Bar.qml`) inside one Row or Column per section. The folder walks up from
  itself to its own slot and reads its neighbours there, by the properties a
  slot carries (`moduleName`, `activeItem`, `entry`, `region`).
- **Hiding.** A Row or Column leaves out invisible children, so setting a
  member slot's `visible` to false gives its room back. The bar never sets a
  slot's `visible` itself, and skips invisible slots when dragging, tabbing
  between panels and hit-testing clicks. Opening animates each member's
  `opacity`. When the folder goes (the plugin is disabled, reloaded, or the
  bar rebuilds), every slot it touched gets `visible` and `opacity` back.
- **Panels.** A member counts as open when the bar marks its slot as owning the
  open popout, or when the widget keeps the panel contract (`open()`, `close()`,
  `opened`) and says `opened`. The folder then shows the member before the
  panel window places itself, with an immediate layout pass.
- **Moves.** The chooser and `tuck`/`untuck` call
  `omarchy-shell shell moveBarWidget <id> <placement>`, the shell's own layout
  write (the one `omarchy bar move` and dragging use). The placement names the
  widget's exact source index, so a move computed from a layout that has since
  changed is refused rather than moving the wrong widget. Indices come from
  `shell.json`'s own order, not the drawn one: the bar pins the tray to the
  inner edge when it draws, but never moves a folder, so the folder finds
  itself in `shell.json` by counting folders.
- **Surviving rebuilds.** Any layout write rebuilds every widget on every
  monitor, the folder included. The service keeps which folders are open (per
  monitor, section and folder number) and which chooser to reopen.

## Known limits

- It relies on the bar's slot structure, which is not a public API. On a bar
  it does not recognise (a replacement bar, a future change), the folder dims,
  says so in its tooltip and hides nothing.
- Hidden widgets still run: folding a widget away saves room, not work.
- A move from the chooser rebuilds the bar, so open panels close, the same as
  dragging a widget does.
- The tray is pinned to its section's inner edge when the bar draws. In the
  right section that puts it inside a folder that holds anything before it.
- An open panel's focus grab swallows hover, so open-on-hover cannot open a
  folder while another panel is open; a click still does.

## Tests

```sh
node tests/test_folder.js      # membership, placements (replayed against the shell's move), wording
node tests/test_hardening.js   # plain text everywhere, no shell, one argv-only process
```

The placement test replays `PluginRegistry.moveBarEntry` on 3000 random
layouts: every put-away lands at the far end of its folder, every bring-back
right beside it, and nothing else moves.

## Removing

`omarchy plugin remove auxxed.folder` takes the folders off the bar, so every
widget they held shows again where it sits, and deletes
`~/.config/omarchy/plugins/auxxed.folder`.

## License

MIT
