# Changelog

0.1.0 to 0.6.0 on 26–27 November 2026, herdr-app 0.1.18; later sections are dated. Newest last.

## 0.1.0: first version
- Themes `macos-light` / `macos-dark` from the Sable macOS tokens: blended to solid hex, ANSI
  colours nudged to 4.5:1 on the card, bright black included.
- Layouts `macos` (shadow card) and `macos-flat` (hairline card), built from Herdr's `main`
  (merged into one in 0.5.0).
- SF Pro UI via `.SystemUIFont` (fixes missing bold in Geist), Menlo terminals.
- Tab bar on the card (`tabs-md`, `props.surface`).

## 0.2.0: polish after first review
- Sidebar selection: pale blue tint → neutral grey.
- Card top corners: tab bar no longer paints over them.
- Hairline added to the shadow card (shadow alone vanished at the top/sides and in dark mode).
- Status bar moved under the card, drawn bare (`status-md`), so it no longer cuts the shadow off.

## 0.3.0: folded sidebar ("rail")
- Spaces show their coloured letter badges, agents their program icons (`spaces-md`, `agents-md`).
- One sidebar button next to the window buttons (`chrome-md`), in the same spot in both states;
  macOS rail 108 px. Cmd+B folds/unfolds; Cmd+Shift+B hides fully.
- Content fade on fold/unfold; then a real width slide (8 steps, 180 ms).
- Fix: a stale render `cx` in the button made folding leave an invisible full-width sidebar.
- Fix: a click mid-slide could make the sidebar remember an in-between width.

## 0.4.0: rail design
- Agents grouped under their space, joined by a line in the space's colour.
- Bigger badges (44 px) and agent icons (28 px); more space between groups.
- Selected space: grey ring with a gap instead of a grey underlay.
- Active agent: a thicker bar on the space's line that slides to the new agent.
- "Needs you" pulses. Hover cards with name, folder, ⌃1–9 shortcut, agents and status;
  anchored right of the icon (an offset version swallowed clicks); hidden after a click.
- Fix: Claude icon seams (SVG declared `1em`); fixed 24×24 copy.

## 0.5.0: one layout, hairline only
- Dropped the drop shadow and with it the separate "macOS Flat" layout: Herdr's layout shadow is
  a flat grey band (sm/md/lg alike), and layered translucent rings were just as stepped.
- The status bar stays bare under the card. Its original reason (not cutting off the shadow) is
  gone, but it still reads better as part of the window.
- Package (`README.md`, `CLAUDE.md`, `install.sh`) for a Git repo; no Editor button in it.

## 0.6.0: smoother fold, no header title
- The fold moves the open sidebar out with the edge instead of re-laying it out every frame;
  the rail takes over within 12 px of the end and fades in from 35% (no empty frames). One
  resize per frame (12 steps over 180 ms) instead of 8.
- Sidebar header: the "Herdr" title and app icon are gone; search sits at the header's end.
- Linux: the rail is 72 px (was 44, too narrow for the 60 px space cells).

## Unreleased: ready to publish (27–30 November 2026)
- Repository laid out like Herdr's config folder (`themes/`, `layouts/`, `mods/`, `keys.json` at
  the root) for herdr.dev/layouts, with `RECIPE.md`.
- Keys apply only in the macOS layout (`layout:macos` in `keys.json`); other layouts keep Herdr's
  Cmd+B.
- Apache License 2.0.
- Screenshots: `preview.png` (light, shown at herdr.dev/layouts) and `preview-dark.png`.
- Side panels from `tab-buttons.json` (`"panel": true`): a button next to Files that opens that
  mod in the right panel; its slot is added to the layout with `layout.set` from the live tree.
- The card's edge matches Sable's flat card: the `selected` grey (#d4d4d5 light) instead of the
  softer `border`; inner lines unchanged.
- Spaces list: no bottom padding in the open sidebar, so a list that fits no longer scrolls by 14px.
- macOS-style scrollers in the Spaces and Agents lists and the Files tree: a 5px rounded overlay
  thumb shown while scrolling, fading out; the tab strip's bar shows only while scrolling.
- Files panel: slides open and shut from the tab bar; sort by name, modified or created; hide dot
  files (`files-md`). The panel's minimum width is 1px so the slide can finish.
- Notifications can go to macOS Notification Center (opt-in, `notifications.json`), with
  terminal-notifier or AppleScript; in-app toast otherwise (`toast-md`).
- Reordering tabs shows where the tab lands: a copy follows the pointer and a blue line marks the
  gap (left or right half of the tab under the pointer).
- Moving agents: drag a tab, an Agents-list row or a rail icon onto another space (or "New
  space") to move it there, running and with its name.
- herdr-chat support (when that mod is installed): "Chat with Claude" in the + menu (`new-menu-md`,
  a copy of Herdr's `new-menu`), Claude's icon and status on chat tabs, a chat/terminal button in
  the tab bar (`tabs-md.chat`), chats in the Agents list and on the rail with what a waiting chat
  waits for, and a closed chat's Claude Code stopped. Ported from Adwaita for Herdr.
- Extra tab bar buttons: `tabs-md` shows buttons for other mods listed in the user's own
  `tab-buttons.json`, so personal buttons live in their own mod and survive reinstalling the theme.
- Tab bar buttons are icons only: Files, Changes, side panels and the extra buttons from
  `tab-buttons.json` drop their text labels (shown on hover instead), like the chat button.

## 2026-12-01: audit fixes
- A closed chat's Claude Code is stopped only when its tab is gone from a space this window shows,
  and a notification says so; chats in other windows or on other machines are left running (H1).
- `tabs-md` reads the chats' status without starting a process per chat, so ended chats cost next
  to nothing in its once-a-second check (M2).
- Tests for the mods' logic (`tests/mods.test.mjs`) and CI: those tests, ruff on `tools/`,
  shellcheck on both scripts (M1). `install.sh` passes shellcheck (L1).
- README: a last-updated stamp, CI and license badges, a Tests section (L3).

## 2026-12-01: drag files from the Files panel
- Files and folders drag out of the Files panel (`files-md`): onto a terminal (Herdr types the path)
  or onto a herdr-chat chat (an @ reference; needs herdr-chat from 2026-12-01).

## 2026-12-01: chat tabs move between spaces
- A herdr-chat tab dropped on a space (or on "New space") moves there. The move only handled
  terminal panes (park, then keep), and a chat tab has none, so the drop did nothing. spaces-md
  now asks herdr-chat to move it (overlay `{move, to}`); needs herdr-chat from 2026-12-01 on.

## 2026-12-02: Gemini chats (agy tabs, + menu)
- The tab bar's chat/terminal button shows on tabs running Antigravity's terminal app (`agy`) too,
  which herdr-chat switches to a Gemini chat on the same conversation (needs herdr-chat from
  2026-12-02 on). Its test is in `tests/mods.test.mjs`.
- "Chat with Gemini" in the **+** menu (`new-menu-md`) when herdr-chat's `herdr-chat-gemini` launcher
  is installed, with its shortcut (Shift+Cmd+G); its icon is agy's from Herdr's program table when
  listed, else a plain sparkle.

## 2026-12-04: files open in their app
- A click on a file in the Files panel (`files-md`) opens it in its default app (`open`,
  `xdg-open`, `start`); ⌥-click previews it in the panel as before, as do remote files and any
  the opener refuses.
- On macOS, `~/.config/herdr-app/open-with.json` can name an app per file type
  (`{"md": "<bundle id>"}`), so another tool can claim a type for the panel without changing the
  system default. A missing file, an unknown type or a malformed entry means the default app.

## 2026-12-07: hide the status bar
- **Cmd+/** (as in Finder and txtbench) or **Show or Hide Status Bar** in the command palette hides
  the status bar: the card slides down to the window's edge as the bar's text fades (180 ms, the
  sidebar's easing), and back. The sidebar is unchanged. Herdr remembers it across restarts. In
  this layout Cmd+/ no longer opens Herdr's help (the Help menu and palette still do).

## 2026-12-08: sidebar button at the header's end
- The sidebar button moved to the header's right end, after search. As the sidebar folds it rides
  the sidebar's edge and comes to rest just right of the window buttons, where it sat before;
  unfolding slides it back out. Search slides under the window buttons' edge rather than over them.
- The sidebar header's icons (1pt lower) and the tab bar's labels and icons (1pt higher) centre on
  the window buttons' line. The hairline under the tab bar is 2pt higher, so the tabs sit midway
  between the card's top edge and the hairline.
- The first tab sits 5pt from the card's left edge (was 10pt), the same as its gap to the card's
  top edge.

## 2026-12-09: "needs you" on the Dock and in Notification Center
- **Dock badge:** Herdr's Dock icon shows a red count of the agents that need you (Herdr's own and
  herdr-chat's chats), as Mail does for unread mail; none when none do.
- **Chats notify when they start waiting or finish a turn.** Herdr notifies for its own agents
  only, so a chat waiting on you (a question, a permission) or done never reached Notification
  Center. `tabs-md` now posts "<space> · <tab> needs you" with what it waits for, or "… has
  finished" with the chat's title; a click shows its tab. Once per wait or turn, not while its tab
  is shown with Herdr in front, never for chats already waiting or done at start.
- A chat's finished turn counts as seen only while its tab is shown with Herdr in front; behind
  another app it stays done (and notifies) until you come back.

## 2026-12-09: notifications say what happened
- A chat's "has finished" notification says how Claude's reply opens (herdr-chat writes it to
  `status.json` from 2026-12-09), not the chat's title: that's its first message, often a command
  such as `/clear`. Without reply text: "Ready for your next message"; a waiting chat with nothing
  said: "Waiting for you". The chat's title is no longer used in notifications.

## 2026-12-29: a key can open a panel
- `tabs-md.panel-<mod>` toggles that panel from `tab-buttons.json` as its button does, as do
  `tabs-md.files` and `tabs-md.changes`. Bind them in keys.json under `layout:macos`.
