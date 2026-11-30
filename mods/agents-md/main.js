// Agents in grouped or priority views; parents take their most urgent sub-agent's place.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";

// Added: a macOS-style overlay scroller. Herdr's built-in bar is a flat, square-ended grey slab that
// can't be styled, so the list scrolls bare (overflow_y_scroll + a ScrollHandle) and this draws the
// thumb over its right edge as macOS's overlay scroller does: 5px, fully rounded, the text colour
// at 45%, shown at once while scrolling and fading out SCROLLER.holdMs after the last scroll. The
// opacity transition is always on (Herdr animates only changes made while one is in place): quick
// in, slow out. It has no handlers, so clicks pass through.
const SCROLLER = { width: 5, inset: 2, min: 28, holdMs: 800,
  fadeIn: { duration: 80, easing: "ease-out" }, fadeOut: { duration: 300, easing: "ease-in-out" } };
function scrollerTouch(view, key, cx) {
  (view.scrolledAt ??= {})[key] = Date.now();
  cx.timer.after(16, (cx) => cx.notify()); // the new offset is there on the next frame
  cx.timer.after(SCROLLER.holdMs + 20, (cx) => cx.notify()); // then fade
}
function scroller(view, key, handle, t) {
  let off, content, viewport;
  try { off = handle.offset().y; content = handle.content_size().height; viewport = handle.viewport_size().height; } catch { return null; }
  if (!(viewport > 0) || !(content > viewport + 1)) return null;
  const track = viewport - SCROLLER.inset * 2;
  const h = Math.max(SCROLLER.min, (track * viewport) / content);
  const top = SCROLLER.inset + (track - h) * Math.min(1, Math.max(0, off / (content - viewport)));
  const shown = Date.now() - (view.scrolledAt?.[key] ?? 0) < SCROLLER.holdMs;
  return div().id(`scroller-${key}`).absolute().right(SCROLLER.inset).top(top).w(SCROLLER.width).h(h).rounded(SCROLLER.width / 2)
    .bg(`${String(t.foreground ?? "#000000").slice(0, 7)}73`)
    .opacity(shown ? 1 : 0).transition("opacity", shown ? SCROLLER.fadeIn : SCROLLER.fadeOut);
}
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too. Changed:
// during a toggle's slide (shared "sidebar.slide", until it settles or its time is up) the sidebar
// keeps its open layout, both ways.
const slideNow = () => { const s = shared("sidebar.slide"); return Boolean(s) && !s.settled && typeof s.until === "number" && Date.now() < s.until; };
const narrow = () => !slideNow() && (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Added: a toggle's slide moves the open sidebar rather than re-laying it out: the content keeps
// its open width in a clipping box and its right edge rides the sidebar's edge, so nothing inside
// re-wraps from frame to frame. Whenever the sidebar switches between open and the rail (as a
// fold settles, as an unfold starts, a drag of its edge) the new content fades and slides in,
// starting partly visible so no frame shows an empty sidebar. Native transitions, no loop.
// `clip` false: only the fade (for content that already follows the edge, like the header).
const FADE_IN = { duration: 180, easing: "ease-out" };
function fade(view, el, cx, clip = true) {
  const mode = narrow();
  if (view.lastMode !== undefined && view.lastMode !== mode && cx) {
    view.entering = true;
    cx.timer.after(16, (cx) => { view.entering = false; cx.notify(); });
  }
  view.lastMode = mode;
  const slide = shared("sidebar.slide");
  // A slide whose record wasn't cleared still ends on time.
  if (cx && slideNow()) cx.timer.after(Math.max(0, slide.until - Date.now()) + 10, (cx) => cx.notify());
  const content = view.entering
    ? el.relative().left(-4).opacity(0.35)
    : el.relative().left(0).opacity(1).transition("opacity", FADE_IN).transition("left", FADE_IN);
  if (!clip) return content;
  const px = find(layout(), "sidebar")?.size?.px;
  const open = shared("sidebar.width") ?? 268;
  const moving = slideNow() && typeof px === "number" && px < open;
  return div().size_full().overflow_hidden().child(div().relative().h_full().flex_none()
    .when(moving, (d) => d.w(open).left(px - open))
    .when(!moving, (d) => d.size_full())
    .child(content));
}

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
// Added: herdr-chat's chats (github.com/CR0CKER/herdr-chat): their Claude Code runs without a
// pane, so agents() leaves them out; tabs-md reads their status files and shares them as
// "herdr-chat.chats". Shaped like agents() entries, with no pane (a click opens the chat's tab).
function chatAgents() {
  const out = [];
  for (const ch of shared("herdr-chat.chats") ?? []) {
    const space = spaces().find((sp) => (sp.tabs ?? []).some((tb) => tb.id === ch.tab));
    if (!space) continue;
    const tab = space.tabs.find((tb) => tb.id === ch.tab);
    out.push({ address: `chat:${ch.session}`, pane: null, space: space.id, space_name: space.name, tab: tab.id,
      tab_index: space.tabs.indexOf(tab), tab_name: tab.name, status: ch.status ?? "idle", app: "herdr-chat",
      title: ch.title || tab.name, pane_name: tab.named ? tab.name : ch.title || null,
      program: { icon: "mods/spaces-md/icons/claude.svg", name: "Claude", key: "claude", agent: true, tint: false },
      seq: ch.at ?? 0, pinned: false, focused: space.active && tab.active, msg: ch.msg ?? null });
  }
  return out;
}

const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
// Added: program icons whose SVG says width/height="1em" render with seams when scaled; use the
// fixed 24x24 copy kept in spaces-md/icons when there is one.
const FIXED_ICONS = { "icons/claude.svg": "mods/spaces-md/icons/claude.svg" };
function icon(p, size, color) {
  if (!p?.icon) return null;
  if (FIXED_ICONS[p.icon]) return image(FIXED_ICONS[p.icon]).w(size).h(size).flex_none();
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}


// Added: drag an agent's row onto a space in the Spaces list to move its tab there (spaces-md
// does the move). See spaces-md "agent.drag".
const DRAG_PX = 10, DRAG_CLEAR_MS = 300;

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.scroll = ScrollHandle.new(); // Added: for the macOS-style scroller
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st }, compact));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  // Added: start an agent drag once the pointer has moved DRAG_PX with the button held.
  dragMove(e, cx) {
    const src = this.dragSrc;
    if (!src) return;
    if (e.pressed_button !== "left") { this.dragSrc = null; if (src.started) this.dragClear(src, cx); cx.notify(); return; }
    if (src.started || Math.hypot(e.position.x - src.x, e.position.y - src.y) < DRAG_PX) return;
    const s = spaces().find((x) => (x.tabs ?? []).some((c) => c.id === src.tab));
    if (!s) return;
    src.started = true; src.at = Date.now();
    setShared("agent.drag", { tab: src.tab, space: s.id, machine: s.machine ?? null, source: "agents", at: src.at,
      label: src.label, icon: src.program?.icon ?? null, tint: Boolean(src.program?.tint) });
    cx.notify();
  }

  dragEnd(cx) {
    const src = this.dragSrc;
    this.dragSrc = null;
    if (src?.started) { this.dragJustEnded = Date.now(); this.dragClear(src, cx); }
    cx.notify();
  }

  dragClear(src, cx) {
    cx.timer.after(DRAG_CLEAR_MS, () => { if (shared("agent.drag")?.at === src.at) setShared("agent.drag", null); });
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    // Changed: on the rail the spaces list shows each space's agents (spaces-md); this list
    // draws nothing there (its block is normally hidden while folded).
    if (collapsed) return v_flex().size_full().bg(t.chrome);
    const sort = sortOf();
    let list = [...agents(), ...chatAgents()]; // Changed: herdr-chat's chats too
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    // A helper's done is its own row's news: it doesn't pull a working parent out of Working.
    const kidRank = (k) => { const s = kidStatus(k, this.listed); return RANK[s === "done" ? "idle" : s] ?? 0; };
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => kidRank(s.t)))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.filter((a) => a.pane).map((a) => a.address)); // Changed: agent.next etc. focus panes: chats have none

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    const row = (a, i, subs = []) => {
      // Added: a herdr-chat chat (no pane) opens its tab on a click; it can't be pinned or dragged.
      const chat = a.app === "herdr-chat" || !a.pane;
      const open = () => (chat ? run("tab.select", { id: a.tab }) : run("pane.focus", { pane: a.pane }));
      const pic = icon(a.program, 16, t.foreground);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(38)
          .mx(8)
          .rounded(8)
          .flex_none()
          .items_center()
          .justify_center()
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => open()) // Changed: a chat opens its tab
          // Changed: the agent's program icon (22px) with its status on the icon's corner, like an
          // app badge, instead of a number; its space and name on hover.
          .tooltip([a.space_name, label(a) ?? a.program?.name].filter(Boolean).join(" · ") || a.address)
          .child(div().relative().size(30).flex_none().flex().items_center().justify_center()
            .child(icon(a.program, 22, t.foreground))
            .child(h_flex().absolute().bottom(-3).right(-5).min_w(14).h(14).px(1).rounded(7).bg(t.chrome)
              .items_center().justify_center().child(this.status(t, a, true))));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      const name = full ? a.space_name || label(a) : more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      // Added: a waiting chat says what it waits for under its name (herdr-chat's status.json;
      // Herdr's own agents carry no such line).
      const waitsFor = a.status === "blocked" && a.msg ? a.msg : null;
      return h_flex()
        .id(`ag-${a.address}`)
        .px(8)
        .h(waitsFor ? 44 : 30)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => { if (Date.now() - (this.dragJustEnded ?? 0) > 200) open(); }) // Changed: a chat opens its tab
        // Added: press and drag the row onto another space to move the agent there.
        .on_mouse_down("left", (e) => { if (a.pane) this.dragSrc = { tab: a.tab, x: e.position.x, y: e.position.y, started: false, label: name, program: a.program }; })
        .when(this.dragSrc?.started && this.dragSrc.tab === a.tab, (el) => el.opacity(0.4))
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .child(v_flex().flex_1().min_w(0) // Changed: a second line for what a waiting chat waits for
          .child(h_flex().min_w(0).gap(5).items_center()
            .child(div().min_w(0).max_w(full && more ? 120 : 200).truncate().text_color(idle ? t.muted : t.foreground).child(name))
            .when(full && Boolean(more), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`\u00b7 ${more}`))))
          .when(Boolean(waitsFor), el => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(waitsFor))))
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address && !chat, el => el.child(pin)) // Changed: a chat has no terminal to pin
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a, byPriority && !isPinned));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    return fade(this, v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents"))
            .child(
              div()
                .id("ag-sort")
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(() => openOverlay({ mod: "agents-md", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
                .tooltip(`Sort agents: ${sort.label}`)
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14)),
            ),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      // Changed: no » unfold control below the list; the sidebar button sits by the window
      // buttons (chrome-md, or tabs-md on the macOS rail).
      // Changed: the list scrolls bare; the macOS-style scroller is drawn over it (see scroller).
      .child(div().relative().flex_1().min_h(0).child(v_flex().id("ag-list").size_full().px(collapsed ? 0 : 8).overflow_y_scroll().track_scroll(this.scroll)
        .on_scroll_wheel((_e, cx) => scrollerTouch(this, "agents", cx)).children(rows)
        // Added: agent drags (see DRAG_PX).
        .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
        .on_window_mouse_up("left", (_e, cx) => this.dragEnd(cx)))
        .child(scroller(this, "agents", this.scroll, t) ?? div())), cx);
  }
}
