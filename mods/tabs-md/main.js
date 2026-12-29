import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle, Popup } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings, nextCommand, checking, props, setShared, focused, appHome, readTextFile, watchFolder, exec, home, hc, notify, agents, setBadge } from "herdr";


// Added: herdr-chat's chats, one line per chat whose bridge runs: "<meta.json>\t<status.json>". Pure sh
// (read, parameter expansion, the kill builtin): no process per chat, so ended chats, which pile
// up in the folder, cost next to nothing each second (audit M2). Both files are one JSON line.
const CHATS_SCRIPT = 'k=\'"pid": \'; for d in "$1"/*/; do [ -f "$d/meta.json" ] && [ -f "$d/status.json" ] || continue; ' +
  'IFS= read -r st < "$d/status.json" || [ -n "$st" ] || continue; ' +
  'pid=${st#*"$k"}; [ "$pid" = "$st" ] && continue; pid=${pid%%[!0-9]*}; ' +
  '[ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || continue; ' +
  'IFS= read -r m < "$d/meta.json" || [ -n "$m" ] || continue; ' +
  'printf \'%s\\t%s\\n\' "$m" "$st"; done';

// Added: the chats CHATS_SCRIPT printed, as { meta, status }; lines that don't parse are left out.
export function parseChats(stdout) {
  const out = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const [metaText, statusText] = line.split("\t");
    try { out.push({ meta: JSON.parse(metaText), status: JSON.parse(statusText) }); } catch { /* not a chat */ }
  }
  return out;
}

// Added: "needs you". How many agents wait on the person: Herdr's own and herdr-chat's chats (which
// Herdr doesn't see), for the red badge on the Dock icon, as Mail counts unread mail.
export function needsYou(agentList, chats) {
  return [...(agentList ?? []), ...(chats ?? [])].filter((a) => a?.status === "blocked").length;
}

// Added: which chats to notify about. Herdr notifies for its own agents only, so a chat that starts
// waiting ("blocked") or finishes a turn unseen ("done") is announced here: once per wait or turn
// (status and `at` name it), never for one already in that state when this mod (re)started (`prev`
// undefined: only remember them, so a reload sends no burst), and not while its tab is shown in the
// window in front (`looking`). Returns the alerts and the record for the next check
// (session → "<status>@<at>").
const ALERTED = new Set(["blocked", "done"]);
export function chatAlerts(prev, chats, shownTab, looking) {
  const next = {}, alerts = [];
  for (const c of chats ?? []) {
    if (!ALERTED.has(c.status)) continue;
    const key = `${c.status}@${c.at}`;
    next[c.session] = key;
    if (prev && prev[c.session] !== key && !(looking && c.tab === shownTab)) alerts.push(c);
  }
  return { next, alerts };
}

// Added: the chats whose finished turn was seen, as saved by pollChats; anything unreadable is none.
const SEEN_KEY = "chatSeen";
function readSeen() {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

// Added: whether a chat's tab is "here", "gone" or "unknown" in `list` (spaces()). Gone only when its
// space is one this window has and no space here holds the tab: a chat in a space this window
// doesn't show (another window, another machine) is unknown, and its bridge is left alone (audit H1).
export function chatTab(meta, list) {
  if ((list ?? []).some(sp => (sp.tabs ?? []).some(tb => tb.id === meta?.tab))) return "here";
  return meta?.space && (list ?? []).some(sp => sp.id === meta.space) ? "gone" : "unknown";
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// To the rail, or back to the width it had. Changed (macOS layouts):
// - the macOS rail is 108px, so the window buttons and the sidebar button both stay in the grey
//   header row, at the same place as when the sidebar is open; elsewhere 72px, which the rail's
//   60px space cells need;
// - the width slides over SLIDE_MS, one resize per frame (Herdr can't animate a layout size
//   natively), easing out. During the slide the sidebar's mods keep their open layout and move it
//   with the edge (their fade()), so nothing inside re-wraps per frame; as the edge settles (within
//   SETTLE_PX of the rail) the slide is marked settled and the rail takes over and fades in.
const RAIL_MAC = 108, RAIL = 72, SLIDE_MS = 180, SLIDE_STEPS = 12, SETTLE_PX = 12;
const railWidth = () => (window()?.platform === "macos" ? RAIL_MAC : RAIL);
function toggleSidebar(cx) {
  // A click during a slide counts from where that slide is heading, so an in-between width is
  // never remembered as the sidebar's open width.
  const slide = shared("sidebar.slide");
  const midSlide = slide && typeof slide.until === "number" && Date.now() < slide.until;
  const width = midSlide ? slide.to : (find(layout(), "sidebar")?.size?.px ?? 268);
  const from = find(layout(), "sidebar")?.size?.px ?? width;
  const wasNarrow = width < 160;
  const target = wasNarrow ? (shared("sidebar.width") ?? 268) : railWidth();
  const id = `${Date.now()}-${Math.random()}`;
  if (cx) setShared("sidebar.slide", { id, to: target, until: Date.now() + SLIDE_MS + 60 });
  if (!wasNarrow) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !wasNarrow);
  // On the rail the spaces list shows each space's agents (spaces-md), so the agents block steps
  // aside while folded: hidden as the fold settles, shown as soon as it unfolds.
  const agentsBlock = (show) => { if (find(layout(), "agents")) run(show ? "layout.show" : "layout.hide", { id: "agents" }); };
  if (wasNarrow) agentsBlock(true);
  if (!cx) { run("layout.resize", { id: "sidebar", px: target }); if (!wasNarrow) agentsBlock(false); return; }
  let settled = false;
  for (let i = 1; i <= SLIDE_STEPS; i++) {
    const p = i / SLIDE_STEPS, eased = 1 - Math.pow(1 - p, 3);
    const px = Math.round(from + (target - from) * eased);
    cx.timer.after(Math.round(SLIDE_MS * p), () => {
      const now = shared("sidebar.slide");
      if (now?.id !== id) return; // a newer click took over
      run("layout.resize", { id: "sidebar", px });
      // The record stays (marked settled), so a click now still counts from this slide's target.
      if (!settled && (i === SLIDE_STEPS || Math.abs(target - px) <= SETTLE_PX)) {
        settled = true;
        if (!wasNarrow) agentsBlock(false);
        setShared("sidebar.slide", { ...now, settled: true });
      }
      if (i === SLIDE_STEPS) setShared("sidebar.slide", null);
    });
  }
}

// Added: the side panel (Files, Changes) slides open and shut the same way: from a sliver to the
// width it had (shared "panel.width"), and back, then hidden. Shared "panel.slide" {id, open, until}
// lets files-md keep its open layout meanwhile, and a click mid-slide counts from that slide's width.
const PANEL_MIN = 1; // a sliver this thin, so hiding it at the end of a close shows no jump
function slidePanel(show, child, cx) {
  const node = find(layout(), "panel");
  if (!node) return;
  const slide = shared("panel.slide");
  const mid = slide && typeof slide.until === "number" && Date.now() < slide.until;
  const px = node.size?.px ?? 368;
  const open = mid ? slide.open : (node.hidden ? (shared("panel.width") ?? px) : px);
  if (!mid && !node.hidden) setShared("panel.width", px);
  if (child) run("layout.select", { stack: "panel-body", child });
  const from = node.hidden ? PANEL_MIN : px, to = show ? open : PANEL_MIN;
  const id = `${Date.now()}-${Math.random()}`;
  setShared("panel.slide", { id, open, show, until: Date.now() + SLIDE_MS + 60 });
  if (node.hidden) { run("layout.resize", { id: "panel", px: from }); run("layout.show", { id: "panel" }); }
  for (let i = 1; i <= SLIDE_STEPS; i++) {
    const p = i / SLIDE_STEPS, eased = 1 - Math.pow(1 - p, 3);
    const step = Math.round(from + (to - from) * eased);
    cx.timer.after(Math.round(SLIDE_MS * p), () => {
      if (shared("panel.slide")?.id !== id) return; // a newer click took over
      run("layout.resize", { id: "panel", px: step });
      if (i < SLIDE_STEPS) return;
      if (!show) { run("layout.hide", { id: "panel" }); run("layout.resize", { id: "panel", px: open }); }
      setShared("panel.slide", null);
    });
  }
}

// Added: a panel's button, or its key (tabs-md.files, .changes, .panel-<mod>): the panel slides open
// on it, or shut when it's the one shown; switching between panels while it's open stays instant.
function togglePanel(id, cx) {
  const root = layout(), panel = find(root, "panel"), slide = shared("panel.slide");
  if (!panel) return;
  const on = !panel.hidden && find(root, "panel-body")?.active === id;
  const closing = slide && !slide.show && Date.now() < slide.until;
  if (on && !closing) slidePanel(false, null, cx);
  else if (!panel.hidden && !closing) run("layout.select", { stack: "panel-body", child: id });
  else slidePanel(true, id, cx);
}
// Whether a command names a panel of this layout.
function panelCommand(command, body) {
  return (command === "files" || command === "changes" || /^panel-./.test(command ?? "")) && Boolean(body?.children?.some((c) => c.id === command));
}

// Added: View ▸ Status Bar, as in Finder and txtbench (⌘/, and "Show or Hide Status Bar" in the
// palette). The status row under the card closes over SLIDE_MS with the same easing, the card's
// foot following it down to the window's edge, then the block is hidden (Herdr remembers that
// across restarts); showing it runs the other way. The sidebar is a column of its own, so it
// doesn't move. The command lives here, not in status-md: Herdr only delivers a mod command to a
// copy that's shown, and the hidden status bar isn't. Shared "status.slide" {id, show, until}
// stays after the slide (status-md fades its text by `show`) and lets a key press mid-slide turn
// it around from where it is.
const STATUS_PX = 28, STATUS_MIN = 1; // the layout's height; a sliver, so the final hide shows no jump
export function statusTarget(node, slide, now = Date.now()) {
  const mid = Boolean(slide) && typeof slide.until === "number" && now < slide.until;
  const showing = mid ? slide.show : !node.hidden;
  return { show: !showing, from: node.hidden ? STATUS_MIN : (node.size?.px ?? STATUS_PX) };
}
function toggleStatusBar(cx) {
  const node = find(layout(), "status");
  if (!node) return;
  const { show, from } = statusTarget(node, shared("status.slide"));
  const to = show ? STATUS_PX : STATUS_MIN;
  const id = `${Date.now()}-${Math.random()}`;
  setShared("status.slide", { id, show, until: Date.now() + SLIDE_MS + 60 });
  if (node.hidden) { run("layout.resize", { id: "status", px: STATUS_MIN }); run("layout.show", { id: "status" }); }
  for (let i = 1; i <= SLIDE_STEPS; i++) {
    const p = i / SLIDE_STEPS, eased = 1 - Math.pow(1 - p, 3);
    const px = Math.round(from + (to - from) * eased);
    cx.timer.after(Math.round(SLIDE_MS * p), () => {
      if (shared("status.slide")?.id !== id) return; // a newer press took over
      run("layout.resize", { id: "status", px });
      if (i === SLIDE_STEPS && !show) { run("layout.hide", { id: "status" }); run("layout.resize", { id: "status", px: STATUS_PX }); }
    });
  }
}

// Added: how far the tab bar's row and hairline end above the block's foot on the card (macOS).
const SURFACE_LIFT = 2;

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// Added: extra tab bar buttons from other mods, listed in the user's own `tab-buttons.json` in
// Herdr's config folder (not part of this theme, so reinstalling keeps it):
//   [{ "mod": "my-mod", "label": "Do it", "icon": "mods/my-mod/icon.svg", "tooltip": "…" }]
// A click opens that mod as an invisible 1×1 window with props {terminal, pane, tab, space, cwd}
// of the focused terminal; the mod does its work and closes itself (`closeOverlay(props().overlay)`).
// An entry with "panel": true is a side panel instead, like Files and Changes: its mod gets a block
// `panel-<mod>` in the layout's panel-body stack (added with layout.set when missing, so it comes
// back after a reinstall), and its button slides the panel open on it.
const BUTTONS_FILE = "tab-buttons.json";
const panelId = (b) => `panel-${b.mod}`;

// Adds missing panel blocks to the shown layout. The tree is the live one (layout()), so the
// person's sizes and hidden states are kept; layout.set alone would fall back to the file's.
function ensurePanels(entries, tried) {
  const want = entries.filter((b) => b.panel && !tried.has(b.mod));
  if (!want.length) return;
  const tree = JSON.parse(JSON.stringify(layout() ?? null));
  const body = find(tree, "panel-body");
  if (!body || !Array.isArray(body.children)) return;
  let added = false;
  for (const b of want) {
    tried.add(b.mod);
    if (body.children.some((c) => c.id === panelId(b))) continue;
    body.children.push({ id: panelId(b), type: "block", content: { mod: b.mod } });
    added = true;
  }
  if (added) run("layout.set", { layout: tree });
}

// Added: what the chat switch does for a tab's panes: "chat" (a herdr-chat chat, to its terminal
// app), "terminal" (Claude Code's or Antigravity's terminal app, agy: to a chat; needs herdr-chat
// from 2026-12-02 for agy) or null (nothing to switch).
function switchable(inTab) {
  if (inTab.some(x => x.mod === "herdr-chat")) return "chat";
  const agent = (x) => x.terminal && (x.app === "claude-code" || x.program?.key === "claude"
    || x.app === "antigravity" || x.program?.key === "antigravity" || x.program?.name === "agy");
  return inTab.some(agent) ? "terminal" : null;
}

function parseButtons(text) {
  try {
    const list = JSON.parse(text ?? "[]");
    return Array.isArray(list) ? list.filter(b => b && typeof b.mod === "string" && b.mod) : [];
  } catch { return []; }
}

function runButton(b) {
  const f = focused() ?? {};
  openOverlay({ mod: b.mod, kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 },
    props: { terminal: f.terminal ?? null, pane: f.pane ?? null, tab: f.tab ?? null, space: f.space ?? null, cwd: f.cwd ?? null } });
}

// Added: drag a tab out of the bar onto a space in the sidebar to move it there (spaces-md does
// the move). While the drag stays in the bar it's still a reorder. See spaces-md "agent.drag".
const DRAG_PX = 10, DRAG_CLEAR_MS = 300;

// Added: the dragged agent's picture follows the pointer, whatever the drag started from (this tab
// bar, the Agents list, the rail). This bar draws it for the whole drag: a Popup is painted above
// the whole window, not clipped to this bar, so one picture can cross the sidebar without a
// handover (two mods taking turns flashed at their border). It sits just below and right of the
// pointer, so the pointer stays over the space it's dropped on; "→ Space" once one is targeted.
const GHOST_ICONS = { "icons/claude.svg": "mods/spaces-md/icons/claude.svg" };
// `d`: what's dragged ({label, icon, tint}); `target`: where it would land, if anywhere.
function dragGhost(t, at, d, target) {
  if (!d || !at) return null;
  const pic = !d.icon ? null : GHOST_ICONS[d.icon] ? image(GHOST_ICONS[d.icon]).size(14) : d.tint ? svg(d.icon).size(14).text_color(t.muted) : image(d.icon).size(14);
  const pill = h_flex().h(29).px(10).gap(7).items_center().rounded(7).text_size(12.8)
    .bg(t.raised).border_1().border_color(target ? t.accent : t.border).shadow_lg().text_color(t.foreground).opacity(0.95)
    .when(Boolean(pic), (el) => el.child(pic))
    .child(div().max_w(170).truncate().child(d.label || "Agent"))
    .when(Boolean(target?.name), (el) => el.child(div().max_w(140).truncate().text_color(t.accent).child(`→ ${target.name}`)));
  // The Popup element itself is placed at the pointer (it would otherwise sit in the row layout).
  return Popup.new("agent-drag-ghost", div().size(1)).absolute().left(at.x + 14).top(at.y + 12).anchor("top_left").content(pill);
}
// Where to draw it: the pointer's spot against this bar while a drag is on (an agent drag, or
// `reordering` tabs within this bar), else null.
function ghostSpot(e, reordering) {
  return (shared("agent.drag") || reordering) && e.pressed_button === "left" ? e.local_position : null;
}

// Added: where a tab dropped before or after another lands (tab.move's 1-based index), or null
// when it stays put. `from`, `to`: 0-based places in the space.
function reorderIndex(from, to, after) {
  const place = after ? (from < to ? to : to + 1) : (from < to ? to - 1 : to);
  return place === from ? null : place + 1;
}

// Added: the shown tab as a chat or as Claude Code's terminal app, switched by herdr-chat (if
// installed: github.com/CR0CKER/herdr-chat), which opens as an invisible overlay to do it. The
// chat button and the tabs-md.chat command.
function chatSwitch() {
  const tab = spaces().find(s => s.active)?.tabs?.find(t => t.active)?.id;
  // 2x2px, no frame: Herdr reads a size up to 1 as a share of the window (a "1x1" overlay was
  // window-sized, and its frame drew a grey line across the window during the switch).
  if (tab) openOverlay({ mod: "herdr-chat", kind: "popup", width: 2, height: 2, frame: "none", props: { switch: tab } });
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    // Added: key commands. `tabs-md.sidebar` (Cmd+B in keys.snippet.json) folds/unfolds the sidebar.
    if (cx && !checking()) cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "sidebar") toggleSidebar(cx);
        else if (command === "chat") chatSwitch(); // Added
        else if (command === "statusbar") toggleStatusBar(cx); // Added
        else if (panelCommand(command, find(layout(), "panel-body"))) togglePanel(command, cx); // Added
      }
    });
    // Added: herdr-chat support when it's installed (the chat toggle, chats' status).
    // Without it, the Dock badge still counts Herdr's own agents (pollChats sets it otherwise).
    const badgeOnly = () => { if (!checking()) { this.badge([]); cx.timer.every(1000, () => this.badge([])); } };
    if (cx) readTextFile(`${appHome()}/mods/herdr-chat/mod.json`).then(text => {
      if (!text) return badgeOnly();
      this.chatInstalled = true; cx.notify();
      if (!checking()) { this.pollChats(cx); cx.timer.every(1000, cx => this.pollChats(cx)); }
    }).catch(badgeOnly);
    // Added: extra buttons (see BUTTONS_FILE); reread when the file changes.
    this.extraButtons = [];
    if (cx && !checking()) cx.spawn(async (cx) => {
      const file = `${appHome()}/${BUTTONS_FILE}`;
      for (;;) {
        this.extraButtons = parseButtons(await readTextFile(file).catch(() => null));
        ensurePanels(this.extraButtons, this.panelsTried ??= new Set());
        cx.notify();
        let batch;
        do batch = await watchFolder(appHome());
        while (batch.length && !batch.some(p => p === file || p === appHome() || p === `${appHome()}/`));
      }
    });
  }

  // Added: herdr-chat's chats (github.com/CR0CKER/herdr-chat): their Claude Code runs without a
  // pane, so Herdr's agent status doesn't reach the tab, the Agents list or the rail. Their bridges
  // write status.json; this bar (always on screen) reads them once a second, keeps the live ones
  // (bridge process running, the chat not switched to the terminal), turns "done" into "idle" once
  // the chat's tab has been shown since (as Herdr does for agents), and shares the list as
  // "herdr-chat.chats" for agents-md and spaces-md. A chat whose tab has been gone from its space
  // for three checks has its bridge stopped (closing a tab doesn't end a terminal outside it), with
  // a notification; a chat in a space this window doesn't show is left alone (see chatTab).
  // Which chats' finished turns were seen is kept in localStorage ("chatSeen": session → the turn's
  // `at`), as Herdr keeps its own agents' in view.json: in memory alone, every reload of this mod
  // (a Herdr restart, a mod update) put each live chat whose last turn had finished back under Done.
  async pollChats(cx) {
    let r;
    try { r = await exec("sh", ["-c", CHATS_SCRIPT, "sh", `${home()}/.local/state/herdr-chat`]); } catch { return; }
    this.chatSeen ??= readSeen();
    this.chatGone ??= {};
    const shownTab = spaces().find(s => s.active)?.tabs?.find(tb => tb.active)?.id;
    const chats = [], live = new Set(), seenBefore = JSON.stringify(this.chatSeen);
    for (const { meta, status } of parseChats(r.stdout)) {
      if (meta?.session) live.add(meta.session);
      if (!meta?.tab || meta.mode === "terminal" || status?.state === "ended") continue;
      const where = chatTab(meta, spaces());
      if (where === "unknown") continue;
      if (where === "gone") {
        this.chatGone[meta.session] = (this.chatGone[meta.session] ?? 0) + 1;
        if (this.chatGone[meta.session] === 3 && meta.bridge) {
          hc(["kill", meta.bridge]).catch(() => {});
          notify({ title: "Chat ended", body: `${status.title || "A chat"}: its tab was closed, so its Claude Code was stopped.`, level: "info" });
        }
        continue;
      }
      delete this.chatGone[meta.session];
      // Seen: its tab is shown while Herdr is in front (behind another app, a finished turn is unseen).
      if (meta.tab === shownTab && window()?.active) this.chatSeen[meta.session] = status.at;
      let st = status.state === "error" ? "blocked" : status.state;
      if (st === "done" && (this.chatSeen[meta.session] ?? 0) >= status.at) st = "idle";
      // msg: what a waiting chat waits for ("Allow Bash?", a question), for the Agents list.
      // summary: how Claude's reply opens, for a finished turn's notification (herdr-chat from
      // 2026-12-09 writes it to status.json's msg when a turn ends).
      chats.push({ session: meta.session, tab: meta.tab, space: meta.space, status: st, kind: status.kind, title: status.title,
        msg: st === "blocked" ? status.msg ?? null : null, summary: st === "done" ? status.msg ?? null : null, at: status.at });
    }
    // Chats whose bridge has stopped drop out of the record after ten checks without them (one
    // missed read, as a status file is rewritten, mustn't put a chat back under Done), so the
    // record can't grow without end.
    this.chatMissing ??= {};
    for (const session of Object.keys(this.chatSeen)) {
      if (live.has(session)) { delete this.chatMissing[session]; continue; }
      this.chatMissing[session] = (this.chatMissing[session] ?? 0) + 1;
      if (this.chatMissing[session] >= 10) { delete this.chatSeen[session]; delete this.chatMissing[session]; }
    }
    if (JSON.stringify(this.chatSeen) !== seenBefore) {
      try { localStorage.setItem(SEEN_KEY, JSON.stringify(this.chatSeen)); } catch { /* kept in memory */ }
    }
    const text = JSON.stringify(chats);
    if (text !== this.chatsText) { this.chatsText = text; setShared("herdr-chat.chats", chats); cx.notify(); }
    this.announce(chats, shownTab);
  }

  // Added: a chat that starts waiting or finishes a turn gets a notification, as Herdr's own agents
  // do (the toast mod takes it to Notification Center when notifications.json says "system"); a
  // click shows its tab. Then the Dock badge, set only when the count changes. The title names its
  // space and tab, like the Agents list; the body is what it waits for, or how Claude's reply
  // opens. Never the chat's title: that's its first message, often a command such as "/clear".
  announce(chats, shownTab) {
    const looking = Boolean(window()?.active);
    const { next, alerts } = chatAlerts(this.chatWaits, chats, shownTab, looking);
    this.chatWaits = next;
    for (const c of alerts) {
      const sp = spaces().find((x) => x.id === c.space), tab = sp?.tabs?.find((x) => x.id === c.tab);
      const where = [sp?.name, tab?.name].filter(Boolean).join(" · ") || "A chat";
      const waiting = c.status === "blocked";
      const body = waiting ? c.msg || "Waiting for you" : c.summary || "Ready for your next message";
      notify({ title: `${where} ${waiting ? "needs you" : "has finished"}`, body,
        level: waiting ? "error" : "success", action: { name: "tab.select", args: { id: c.tab } } });
    }
    this.badge(chats);
  }

  badge(chats) {
    const n = needsYou(agents(), chats);
    const text = n > 0 ? String(n) : null;
    if (text !== this.badgeText) { this.badgeText = text; setBadge(text); }
  }

  // Added: ends an agent drag shortly after release, so the drop target reads it first.
  dragClear(src, cx) {
    cx.timer.after(DRAG_CLEAR_MS, () => { if (shared("agent.drag")?.at === src.at) setShared("agent.drag", null); });
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    // Added: props.surface puts the bar on the layout's card (the macOS layouts), else chrome.
    const bar = props()?.surface ? t.surface : t.chrome;
    // Added: while the sidebar is the rail (narrower than 160px), the tab bar shows its button.
    const sidebarNode = find(layout(), "sidebar");
    const railed = Boolean(sidebarNode) && !sidebarNode.hidden && (sidebarNode.size?.px ?? Infinity) < 160
      && find(layout(), "brand")?.content?.mod !== "chrome-md"; // chrome-md keeps its own button on the rail
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      // Changed: a herdr-chat tab (its pane is the chat mod; Claude Code runs without a pane) shows
      // Claude's icon (the fixed-size copy) and the chat's status, which Herdr's tab status can't see.
      const chat = !lead?.program?.icon && panes().some(p => p.tab === c.id && p.mod === "herdr-chat");
      const program = chat ? { icon: "mods/spaces-md/icons/claude.svg", tint: false } : lead?.program;
      const chatInfo = (shared("herdr-chat.chats") ?? []).find(ch => ch.tab === c.id);
      const chatState = chatInfo && ["working", "blocked", "done"].includes(chatInfo.status) && !["working", "blocked", "done"].includes(c.status) ? chatInfo.status : null;
      const name = label(c, lead);
      const over = this.overTab?.i === i && this.dragSrc?.reordering && this.dragSrc.tab !== c.id; // Added
      return h_flex().id(`tab-${c.id}`).relative().h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? t.border : bar).bg(c.active ? t.raised : bar).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation(); this.pressed = i;
          this.dragSrc = { tab: c.id, x: e.position.x, y: e.position.y, started: false, label: name, program }; // Added
          if (e.click_count === 2) run("tab.rename", { id: c.id });
        })
        .when((this.dragSrc?.started || this.dragSrc?.reordering) && this.dragSrc.tab === c.id, (el) => el.opacity(0.4)) // Added: being moved
        // Added: reordering: the tab under the pointer says which side the dragged one lands on.
        .on_mouse_move((e, cx) => {
          if (!this.dragSrc?.reordering) return;
          const after = e.local_position.x > e.bounds.width / 2;
          if (this.overTab?.i !== i || this.overTab.after !== after) { this.overTab = { i, after }; cx.notify(); }
        })
        .when(over, (el) => el.child(div().absolute().top(3).bottom(3).w(2).rounded(1).bg(t.accent)
          .when(this.overTab.after, (d) => d.right(-3)).when(!this.overTab.after, (d) => d.left(-3))))
        .on_mouse_up("left", () => {
          if (this.dragSrc?.started || this.dragSrc?.reordering) return; // Added: drags end in on_window_mouse_up
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(Boolean(chatState), el => el.child(chatState === "working" // Added: a chat's status
          ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)
          : div().size(6).rounded(3).bg(t[chatState])))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Changed: on the card (props.surface) the first tab sits 5pt from the card's left edge, the same
    // as its gap to the card's top edge (measured on a 2x capture; it was 10pt). Elsewhere 10pt.
    const startPadding = props()?.surface ? 5 : 10;
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(startPadding, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : startPadding;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    // Added: panels from tab-buttons.json (those whose block is in the layout) count as panels too.
    const customPanels = (this.extraButtons ?? []).filter((b) => b.panel && (body?.children ?? []).some((c) => c.id === panelId(b)));
    this.syncPanel(space, panel, body, [...enabled, ...customPanels.map(panelId)]);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      // Changed: icon only, like the chat button beside it; the name shows on hover.
      return h_flex().id(`panel-${id}`).size(26).flex_none().items_center().justify_center().rounded(6)
        .bg(on ? t.selected : bar).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop).tooltip(label)
        // Changed: the panel slides open and shut (togglePanel).
        .on_click((_e, cx) => togglePanel(id, cx)).child(svg(icon).size(14));
    };
    // On the card (props.surface) the bar has no fill of its own, so the card's rounded corners show.
    // Changed: on the card (the macOS layouts) the row, hairline included, ends 2pt above the block
    // (SURFACE_LIFT, the wrapper at the end), so the tab labels and icons centre on the window buttons'
    // line, as the sidebar header's icons do, and the tabs sit midway between the card's top edge
    // and the hairline (5pt each side; measured on a 2x capture).
    const row = h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().when(!props()?.surface, el => el.bg(bar))
      .border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .relative() // Added: the drag ghost's spot is placed against the bar
      .when(Boolean(this.ghostAt && shared("agent.drag")), (el) => el.child(dragGhost(t, this.ghostAt, shared("agent.drag"), shared("agent.dropTarget"))))
      .when(Boolean(this.ghostAt && !shared("agent.drag") && this.dragSrc?.reordering), (el) => el.child(dragGhost(t, this.ghostAt,
        { label: this.dragSrc.label, icon: this.dragSrc.program?.icon ?? null, tint: Boolean(this.dragSrc.program?.tint) }, null)))
      // Added: a tab pressed and dragged out of the bar becomes an agent drag ("agent.drag").
      .on_window_mouse_move((e, cx) => {
        const at = ghostSpot(e, this.dragSrc?.reordering); // Added: the drag's picture follows
        if (at || this.ghostAt) { this.ghostAt = at; cx.notify(); }
        const src = this.dragSrc;
        if (!src) return;
        if (e.pressed_button !== "left") { this.dragSrc = null; if (src.started) this.dragClear(src, cx); cx.notify(); return; }
        const y = e.local_position.y, out = y < 0 || y > e.bounds.height;
        // Added: within the bar, a press moved DRAG_PX reorders tabs (see reorderIndex).
        if (!src.started && !out && !src.reordering && Math.hypot(e.position.x - src.x, e.position.y - src.y) >= DRAG_PX) {
          src.reordering = true; this.overTab = null; cx.notify();
        }
        if (!src.started && out && src.reordering) { src.reordering = false; this.overTab = null; cx.notify(); }
        if (!src.started && out && Math.hypot(e.position.x - src.x, e.position.y - src.y) >= DRAG_PX) {
          const s = spaces().find((x) => (x.tabs ?? []).some((c) => c.id === src.tab));
          if (!s) return;
          src.started = true; src.at = Date.now(); this.pressed = null;
          setShared("agent.drag", { tab: src.tab, space: s.id, machine: s.machine ?? null, source: "tabs", at: src.at,
            label: src.label, icon: src.program?.icon ?? null, tint: Boolean(src.program?.tint) });
          cx.notify();
        }
      })
      .on_window_mouse_up("left", (_e, cx) => {
        if (this.ghostAt) { this.ghostAt = null; cx.notify(); }
        const src = this.dragSrc;
        if (!src) return;
        cx.timer.after(0, (cx) => { if (this.dragSrc === src) this.dragSrc = null; cx.notify(); });
        if (src.started) this.dragClear(src, cx);
        // Added: a reorder within the bar lands before or after the tab last under the pointer.
        const over = this.overTab;
        this.overTab = null;
        if (src.reordering && over && shown[over.i]) {
          const from = space.tabs.findIndex((x) => x.id === src.tab), to = space.tabs.findIndex((x) => x.id === shown[over.i].id);
          const index = from < 0 || to < 0 ? null : reorderIndex(from, to, over.after);
          if (index) run("tab.move", { id: src.tab, index });
        }
        this.pressed = null;
      })
      .on_scroll_wheel(e => this.wheel(e))
      .when(railed, el => el.child(div().id("sidebar-show").size(28).flex_none().flex().items_center().justify_center().rounded(6)
        .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
        .on_click((_e, cx) => toggleSidebar(cx)).tooltip("Show sidebar (⌘B)")
        .child(svg("mods/workspace-chrome/sidebar.svg").size(18))))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().mode("scrolling").track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu-md", kind: "popup", width: 250, height: 512 }))) // Changed: new-menu-md
      // Added: chat / terminal switch for a Claude Code or agy tab (with herdr-chat installed): filled while it's a chat.
      .when(Boolean(this.chatInstalled) && Boolean(space), el => {
        const current = (space.tabs ?? []).find(tb => tb.active)?.id;
        const inTab = panes().filter(x => x.tab === current);
        const kind = switchable(inTab);
        if (!kind) return el;
        const isChat = kind === "chat";
        return el.child(div().id("chat-switch").size(26).flex_none().flex().items_center().justify_center().rounded(6)
          .bg(isChat ? t.selected : t.hover + "00").text_color(isChat ? t.foreground : t.dim)
          .hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
          .tooltip(isChat ? "Show as terminal" : "Show as chat")
          .on_click(() => chatSwitch()).child(svg("mods/tabs-md/chat.svg").size(14)));
      })
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .children(customPanels.map((b) => panelButton(panelId(b), b.label ?? b.mod, b.icon ?? "mods/files/file.svg"))) // Added
      // Changed: a button with an icon shows only the icon (its tooltip, or else its label, on
      // hover); one without an icon keeps its label so it isn't blank.
      .children((this.extraButtons ?? []).filter((b) => !b.panel).map((b, i) => {
        const icon = typeof b.icon === "string" && b.icon ? b.icon : null;
        const label = typeof b.label === "string" && b.label ? b.label : null;
        const tip = typeof b.tooltip === "string" && b.tooltip ? b.tooltip : label;
        return h_flex().id(`extra-${i}-${b.mod}`).h(26).flex_none().items_center().justify_center().rounded(6)
          .when(Boolean(icon), el => el.w(26)).when(!icon, el => el.px(8).text_size(12))
          .bg(bar).text_color(t.muted)
          .hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
          .on_click(() => runButton(b))
          .when(Boolean(tip), el => el.tooltip(tip))
          .child(icon ? svg(icon).size(14) : label ?? b.mod);
      }))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs-md/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs-md/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs-md/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
    return props()?.surface ? div().size_full().pb(SURFACE_LIFT).child(row) : row;
  }
}
