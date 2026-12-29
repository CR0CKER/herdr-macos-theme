# macOS theme for Herdr

Last updated: 2026-12-09 07:13 PM CET

[![CI](https://github.com/CR0CKER/herdr-macos-theme/actions/workflows/ci.yml/badge.svg)](https://github.com/CR0CKER/herdr-macos-theme/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/github/license/CR0CKER/herdr-macos-theme)](LICENSE)

A native-feeling macOS look for the [Herdr](https://herdr.dev) desktop app, the terminal app
for coding agents. It ports [sable-theme-macos](https://github.com/CR0CKER/sable-theme-macos), a
theme for the Sable Matrix client that follows the Slack-for-Mac layout:

- **One grey window.** Window and sidebar share Apple's window grey (`#ebebed` light, `#29292b` dark).
- **An inset content card.** The tab bar and terminals sit on a white (dark: `#1e1e1f`) card,
  4 px from the window edge, with 12 px corners and a hairline edge (no drop shadow: Herdr's
  layout shadow draws a flat grey band rather than a soft blur).
- **Apple system colours.** System blue accent; the terminal palette is built from Apple's hues,
  each adjusted only as far as needed for 4.5:1 contrast.
- **System fonts.** SF Pro for the interface (with real bold) and Menlo for terminals.
- **Light and dark**, following the system appearance.

It's one layout, **macOS**, with a light and a dark theme (`macos-light`, `macos-dark`).

![macOS, light](preview.png)
![macOS, dark](preview-dark.png)

## The sidebar

- **Folding:** the sidebar button sits at the header's right end, after search. As the sidebar
  folds it slides with the sidebar's edge and comes to rest just right of the window buttons,
  as in Finder, Mail and Notes; unfolding slides it back out. **Cmd+B** does the same. **Cmd+Shift+B**
  hides the sidebar completely. No app title or icon in the header: just the window buttons,
  the sidebar button and search.
- **Motion:** the sidebar slides open and closed (180 ms). Its content moves out with the edge
  rather than squeezing, and the folded rail fades in as the edge settles.
- **Folded rail:** each space shows its coloured letter badge, with that space's agents under it.
  A line in the space's colour joins them.
  - The selected space has a grey ring around its badge.
  - The active agent is marked by a thicker stretch of the line, which slides to the new agent
    when focus moves.
  - "Needs you" pulses gently.
  - Resting the pointer on a badge or icon shows a card: name, folder, shortcut (⌃1–9),
    agents and status.

## Status bar

- **Cmd+/** hides the status bar under the card, as in Finder (or **Show or Hide Status Bar** in
  the command palette, Cmd+Shift+P). The card slides down to the window's edge as the bar's text
  fades (180 ms), and back. The sidebar stays as it is. Herdr remembers it across restarts.
- Cmd+/ opens Herdr's help in other layouts; in this one, help is in the Help menu and the palette.

## Files panel

- The **Files** and **Changes** buttons in the tab bar slide the side panel open and shut. The file
  list keeps its width and rides the edge rather than squeezing.
- **Sort** from the panel's header: click **Name** to move on to **Modified** and **Created** (newest
  first, folders and files together, each row showing its date), and back.
- The **eye** button next to it hides or shows dot files (`.git`, `.claude`, …).
- Both choices are remembered.
- **Click** a file to open it in its default app; **⌥-click** to preview it in the panel instead
  (files on another machine always preview). On macOS, `open-with.json` in Herdr's folder can
  name another app per file type by bundle id, e.g. `{"md": "com.example.editor"}`.
- **Drag** a file or folder out of the list onto a terminal (Herdr types its path) or onto a
  [herdr-chat](https://github.com/CR0CKER/herdr-chat) chat (an @ reference in the message).

## Reordering tabs

Drag a tab sideways in the tab bar. A copy follows the pointer and a thin blue line shows where it
will land: on the left half of a tab it goes before it, on the right half after it.

## Moving agents between spaces

Drag an agent onto another space in the sidebar to move it there. It keeps running, and its tab
keeps its name. You can drag:

- a **tab** out of the tab bar (dragging within the bar still reorders tabs);
- a **row** in the Agents list;
- an **agent icon** on the folded rail.

While you drag, a copy of the tab follows the pointer, the space under it is outlined in blue, and a **New space** row appears at
the end of the list: drop there to give the agent a space of its own (named after its folder).
Moves stay on one machine. A tab split into several panes arrives with its panes side by side.

## Extra tab bar buttons

Other mods can add buttons to the tab bar, next to Files. List them in your own
`~/.config/herdr-app/tab-buttons.json` (the installer never touches it, so reinstalling the
theme keeps your buttons):

```json
[{ "mod": "my-mod", "label": "Do it", "icon": "mods/my-mod/icon.svg", "tooltip": "What it does" }]
```

Add `"panel": true` to make an entry a side panel like Files: its mod gets a slot in the panel
(added to the layout automatically, also after a reinstall), and its button slides the panel open
on it, remembered per space. For a shortcut, bind `tabs-md.panel-my-mod` (or `tabs-md.files`,
`tabs-md.changes`) under `layout:macos` in keys.json: it does what the button does. Otherwise, a click opens that mod as an invisible 1×1 window with the focused terminal in its props
(`terminal`, `pane`, `tab`, `space`, `cwd`); the mod does its job and closes itself with
`closeOverlay(props().overlay)`. A window doesn't take the keyboard, so focus stays where it was.
For a shortcut, bind `mod.open:my-mod` in keys.json; the mod then falls back to `focused()`.

The bar shows these buttons, like Files and the chat button, as icons only; the tooltip (or the
label, when there is no tooltip) shows on hover. A button without an icon shows its label.

## Chats with herdr-chat

With the [herdr-chat](https://github.com/CR0CKER/herdr-chat) mod installed (Claude Code as a chat
instead of its terminal), the theme works with it:

- **Chat with Claude** in the tab bar's **+** menu (`new-menu-md`, a copy of Herdr's `new-menu`), and
  **Chat with Gemini** when herdr-chat's Gemini launcher is installed (herdr-chat from 2026-12-02).
- Chat tabs show Claude's icon and the chat's status (spinner, or a dot while it waits or is done).
- A **chat button** in the tab bar switches a Claude Code or Antigravity (`agy`) tab between chat and terminal (also the
  `tabs-md.chat` command).
- Chats appear in the Agents list and on the rail like other agents; a click opens the chat's tab.
  A waiting chat says under its name what it waits for ("Allow Bash?", a question).
- A chat that starts waiting on you, or finishes a turn while you aren't looking, gets a
  **notification**, as Herdr's own agents do: "Tools · Debug needs you" with what it waits for, or
  "Tools · Debug has finished" with how Claude's reply opens (herdr-chat from 2026-12-09; before
  that, or for a turn without reply text, "Ready for your next message"). A click shows its tab. Once per wait or turn,
  not while its tab is shown with Herdr in front, and not for chats already waiting or done when
  Herdr (or the theme) starts. A turn that finishes in the shown tab while Herdr is behind another
  app counts as unseen: it notifies, and the chat shows as done until you come back.
- A chat's Claude Code is stopped once its tab has been closed, with a notification. Only chats
  in a space this window shows are stopped this way: a chat elsewhere is left running.

A chat's Claude Code runs without a pane, so Herdr's own lists don't see it: `tabs-md` reads each
chat's status file in `~/.local/state/herdr-chat/` once a second and shares the list with
`agents-md` and `spaces-md`. Without herdr-chat none of this shows.

## Dock badge

Herdr's Dock icon shows a red count of the agents that need you, as Mail counts unread mail:
Herdr's own agents and herdr-chat's chats. No badge when none do. `tabs-md` sets it, checking once
a second.

## Notifications in Notification Center

Herdr shows its notifications ("needs you", "done", errors) inside the window. To get them in
macOS Notification Center instead, create `~/.config/herdr-app/notifications.json`:

```json
{ "system": true }
```

Every notification then goes to the system. Two ways to post, tried in this order:

- **terminal-notifier**: clicking a notification brings Herdr forward and goes to the agent. Set
  it up once with Herdr's name and icon:

  ```sh
  brew install terminal-notifier
  sh tools/herdr-notifications.sh   # builds ~/Applications/Herdr Notifications.app
  ```

  then allow **Herdr** in System Settings > Notifications. (Plain terminal-notifier works too,
  under its own name and icon. Run straight from Homebrew it may fail with "Notifications are
  not allowed for this application", because macOS never registered it as an app; the script
  does that.)
- **AppleScript** (built in), used while terminal-notifier is missing or not allowed: macOS shows
  the notification as Script Editor's, and clicking it opens Script Editor rather than the agent.

If neither gets through, the usual in-app toast shows, with a hint. On Linux the same setting uses
`notify-send`. Delete the file, or set `"system": false`, for the in-app toasts again.

## Install

Requires Herdr 0.1.18 or later (built and tested on herdr-app 0.1.18, herdr-core 0.1.22).

Ask your agent in Herdr to add the layout, as with any layout from
[herdr.dev/layouts](https://herdr.dev/layouts): it follows `RECIPE.md` and Herdr's own instructions
(copy `layouts/`, `mods/` and `themes/`, merge `keys.json`, check each mod, switch to the layout).

Or, from a clone of this repo (needs `python3`):

```sh
sh install.sh            # stops if a file would overwrite a different one
sh install.sh --switch   # also switch to the macOS layout
sh install.sh --force    # overwrite differing files and key bindings
```

It copies `themes/`, `layouts/` and `mods/` into `~/.config/herdr-app` (or `$HERDR_APP_HOME`),
merges `keys.json` into yours, and runs `herdr-app check` on each mod. Herdr picks the files up
while running. The keys (**Cmd+B** folds the sidebar, **Cmd+Shift+B** hides it, **Cmd+/** hides the
status bar) apply only while
the macOS layout is shown; other layouts keep Herdr's own.

Switch layouts with **Cmd+Shift+L**, or in Herdr's Settings (the layout has a preview picture).

**Uninstall:** delete `themes/macos-*.json`, `layouts/macos.{json,svg}` and the seven
`mods/*-md` folders from Herdr's config folder, and the `"layout:macos"` section from `keys.json`.

## Linux

The files are the same on Linux (tested only on macOS so far). The fonts fall back automatically:
`.SystemUIFont` becomes the desktop's sans font, and Menlo (missing) becomes JetBrains Mono. The
collapsed rail is 72 px wide instead of 108 px, because there are no macOS window buttons to
leave room for. The fold was tested on Asahi Linux (GNOME): slide, rail and header.

## Repository layout

What gets installed mirrors Herdr's config folder:

```
themes/           macos-light.json, macos-dark.json        (generated by tools/gen.py)
layouts/          macos.json, macos.svg preview            (generated by tools/mklayout.py)
mods/             tabs-md, status-md, spaces-md, agents-md, chrome-md, toast-md, files-md, new-menu-md
keys.json         Cmd+B / Cmd+Shift+B / Cmd+/ for the macOS layout
RECIPE.md         the brief another agent can build the layout from
preview.png       light screenshot (herdr.dev/layouts shows it); preview-dark.png, dark
tools/            generators, base layout, screenshot helpers (macOS)
tests/            the mods' logic, run with Node (Herdr's modules stubbed)
upstream/         Herdr's unmodified originals of the cloned mods (0.1.18), for diffing
reference/sable/  the Sable macOS theme CSS this was ported from
```

Every change inside a cloned mod is marked `// Added:` or `// Changed:`; diff a clone against its
original in `upstream/herdr-0.1.18/mods/` to see them all.

## Tests

```sh
node --test tests/mods.test.mjs                       # the mods' logic (Herdr's modules stubbed)
uvx ruff check tools                                  # the generators (ruff.toml)
shellcheck install.sh tools/herdr-notifications.sh
```

CI runs all three on every pull request (`.github/workflows/ci.yml`).

## License

Apache License 2.0 (`LICENSE`); see `NOTICE` for the parts that come from Herdr and others.
