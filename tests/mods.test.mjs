// Tests for the mods' logic (node --test tests/). The mods import Herdr's modules, which only exist
// inside Herdr: load() reads a mod's main.js, drops its imports, defines each imported name as an
// inert stand-in (or one from `stubs`), and exports the inner names a test asks for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

async function load(mod, names, stubs = {}) {
  const source = readFileSync(join(here, "..", "mods", mod, "main.js"), "utf8");
  const imported = [...source.matchAll(/^import\s*\{([\s\S]*?)\}\s*from/gm)]
    .flatMap((m) => m[1].split(",").map((x) => x.trim()).filter(Boolean));
  globalThis.__stubs = stubs;
  const head = imported.map((n) => n === "View" ? "class View {}"
    : `const ${n} = (...a) => (globalThis.__stubs.${n} ?? (() => undefined))(...a);`).join("\n");
  const body = source.replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, "");
  const dir = mkdtempSync(join(tmpdir(), "herdr-macos-test-"));
  const path = join(dir, "main.mjs");
  const own = names.filter((n) => !new RegExp(`^export (function|const) ${n}\\b`, "m").test(body));
  writeFileSync(path, `${head}\nglobalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };\n${body}\n${own.length ? `export { ${own.join(", ")} };` : ""}`);
  try { return await import(path); } finally { rmSync(dir, { recursive: true }); }
}

// ---- tabs-md: herdr-chat's chats (audit H1, M2) ------------------------------------------------

const tabs = await load("tabs-md", ["CHATS_SCRIPT", "parseChats", "chatTab", "parseButtons", "switchable"]);

test("a chat whose tab is in a space here is here", () => {
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, [{ id: "s1", tabs: [{ id: "t1" }] }]), "here");
});

test("a chat whose space is here but whose tab is not is gone", () => {
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, [{ id: "s1", tabs: [{ id: "t2" }] }]), "gone");
});

test("a chat in a space this window doesn't show is unknown, never gone", () => {
  assert.equal(tabs.chatTab({ space: "other", tab: "t1" }, [{ id: "s1", tabs: [] }]), "unknown");
  assert.equal(tabs.chatTab({ tab: "t1" }, [{ id: "s1", tabs: [] }]), "unknown");
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, []), "unknown");
});

test("a chat moved to another space here is still here", () => {
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, [{ id: "s1", tabs: [] }, { id: "s2", tabs: [{ id: "t1" }] }]), "here");
});

test("parseChats reads meta and status, skipping what doesn't parse", () => {
  const out = tabs.parseChats('{"tab":"t1"}\t{"state":"idle","pid":1}\nnot json\tx\n\n');
  assert.deepEqual(out, [{ meta: { tab: "t1" }, status: { state: "idle", pid: 1 } }]);
});

test("the chats script lists live bridges only, without a process per chat", () => {
  const root = mkdtempSync(join(tmpdir(), "herdr-chat-state-"));
  try {
    const chat = (name, status, meta = { session: name, tab: `t-${name}` }) => {
      mkdirSync(join(root, name));
      writeFileSync(join(root, name, "meta.json"), JSON.stringify(meta));
      // As the bridge writes it: json.dump, one line, ": " between key and value.
      writeFileSync(join(root, name, "status.json"), JSON.stringify(status).replace(/":/g, '": '));
    };
    const dead = spawnSync("sh", ["-c", "exit 0"]).pid; // finished: its pid no longer runs
    chat("live", { state: "idle", pid: process.pid, at: 1 });
    chat("dead", { state: "ended", pid: dead, at: 1 });
    chat("nopid", { state: "idle", at: 1 });
    mkdirSync(join(root, "empty"));
    const out = execFileSync("sh", ["-c", tabs.CHATS_SCRIPT, "sh", root], { encoding: "utf8" });
    assert.deepEqual(tabs.parseChats(out).map((c) => c.meta.session), ["live"]);
    assert.equal(tabs.parseChats(out)[0].status.pid, process.pid);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("the chats script finds nothing in a missing folder", () => {
  const out = execFileSync("sh", ["-c", tabs.CHATS_SCRIPT, "sh", "/nonexistent/herdr-chat"], { encoding: "utf8" });
  assert.deepEqual(tabs.parseChats(out), []);
});

test("the chat switch shows on chats and on Claude Code and agy tabs, not on plain shells", () => {
  const sw = tabs.switchable;
  assert.equal(sw([{ mod: "herdr-chat", terminal: null }]), "chat");
  assert.equal(sw([{ terminal: "t1", app: "claude-code", program: { key: "claude" } }]), "terminal");
  // Antigravity's terminal app (agy): herdr-chat switches it to a Gemini chat (2026-12-02).
  assert.equal(sw([{ terminal: "t1", app: "antigravity", program: { key: "shell" } }]), "terminal");
  assert.equal(sw([{ terminal: "t1", app: null, program: { key: "antigravity" } }]), "terminal");
  assert.equal(sw([{ terminal: "t1", app: null, program: { key: "program", name: "agy" } }]), "terminal");
  assert.equal(sw([{ terminal: "t1", app: null, program: { key: "shell" } }]), null);
  assert.equal(sw([]), null);
});

test("tab buttons need a mod name; anything else reads as none", () => {
  assert.deepEqual(tabs.parseButtons('[{"mod":"files"},{"mod":""},{"x":1},null]'), [{ mod: "files" }]);
  assert.deepEqual(tabs.parseButtons("{not json"), []);
  assert.deepEqual(tabs.parseButtons(null), []);
});

// ---- toast-md: the shell line a notification click runs ---------------------------------------

const toast = await load("toast-md", ["quote"]);

test("quote makes any text one literal shell word", () => {
  for (const s of ["plain", "it's", "$(touch /tmp/x) `id` ; rm -rf ~", "'''", "a\nb", ""]) {
    assert.equal(execFileSync("sh", ["-c", `printf %s ${toast.quote(s)}`], { encoding: "utf8" }), s);
  }
});

// ---- files-md: sorting and dates ---------------------------------------------------------------

const files = await load("files-md", ["sortEntries", "shortDate", "openWithApp"]);

test("open-with.json picks an app by file type, and anything doubtful means the default app", () => {
  const cfg = JSON.stringify({ md: "com.example.editor", txt: "x; rm -rf ~", pdf: 5 });
  assert.equal(files.openWithApp(cfg, "notes/Plan.MD"), "com.example.editor");
  assert.equal(files.openWithApp(cfg, "a.md.d/README"), null);
  assert.equal(files.openWithApp(cfg, "a.txt"), null);
  assert.equal(files.openWithApp(cfg, "a.pdf"), null);
  assert.equal(files.openWithApp(cfg, "a.constructor"), null);
  assert.equal(files.openWithApp("not json", "a.md"), null);
  assert.equal(files.openWithApp(null, "a.md"), null);
});

test("a date today shows its time, this year its day, else its year", () => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 5);
  assert.equal(files.shortDate(today.getTime() / 1000), "09:05");
  assert.equal(files.shortDate(new Date(2001, 0, 2).getTime() / 1000), "2001");
  assert.equal(files.shortDate(0), "");
});

// ---- status-md: the agents count ------------------------------------------------------------------
// herdr-chat's chats run Claude Code without a pane, so agents() leaves them out; the status bar
// counted 0 agents while a chat worked (2026-12-02). Chats come from tabs-md's shared list.

const status = await load("status-md", ["agentCounts"]);

test("the status bar counts Herdr's agents and the chats whose tabs are open", () => {
  const sp = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t2" }] }];
  const agents = [{ status: "working" }, { status: "blocked" }];
  const chats = [{ tab: "t1", status: "working" }, { tab: "t2", status: "blocked" }, { tab: "gone", status: "blocked" }];
  assert.deepEqual(status.agentCounts(agents, chats, sp), { total: 4, needs: 2 });
  assert.deepEqual(status.agentCounts([], null, sp), { total: 0, needs: 0 });
});

// ---- the status bar toggle (tabs-md ⌘/, status-md's fade) ------------------------------------------

const tabsStatus = await load("tabs-md", ["statusTarget"]);
const statusFade = await load("status-md", ["statusFaded"]);

test("⌘/ hides a shown status bar from its height and shows a hidden one from the sliver", () => {
  assert.deepEqual(tabsStatus.statusTarget({ size: { px: 28 } }, null), { show: false, from: 28 });
  assert.deepEqual(tabsStatus.statusTarget({ hidden: true, size: { px: 28 } }, null), { show: true, from: 1 });
  // A finished slide's record stays; it doesn't override the layout once its time is up.
  assert.deepEqual(tabsStatus.statusTarget({ hidden: true, size: { px: 28 } }, { show: true, until: 0 }), { show: true, from: 1 });
});

test("a press mid-slide reverses from where the bar is", () => {
  const now = 1000;
  assert.deepEqual(tabsStatus.statusTarget({ size: { px: 12 } }, { show: false, until: now + 50 }, now), { show: true, from: 12 });
  assert.deepEqual(tabsStatus.statusTarget({ size: { px: 9 } }, { show: true, until: now + 50 }, now), { show: false, from: 9 });
});

test("the status bar's text fades only while it's hiding or hidden", () => {
  assert.equal(statusFade.statusFaded({ show: false }), true);
  assert.equal(statusFade.statusFaded({ show: true }), false);
  assert.equal(statusFade.statusFaded(null), false);
});

// ---- tabs-md: a key opens a panel, as its button does (tabs-md.files, .changes, .panel-<mod>) -------

test("a command opens a panel the layout has, and nothing else", async () => {
  const { panelCommand } = await load("tabs-md", ["panelCommand"]);
  const body = { children: [{ id: "files" }, { id: "panel-notes" }] };
  assert.equal(panelCommand("files", body), true);
  assert.equal(panelCommand("panel-notes", body), true);
  assert.equal(panelCommand("panel-gone", body), false);
  assert.equal(panelCommand("changes", body), false);
  assert.equal(panelCommand("statusbar", { children: [{ id: "statusbar" }] }), false);
  assert.equal(panelCommand("files", null), false);
});

test("a panel's button or key opens it, switches to it, closes it, and reopens it mid-close", async () => {
  const store = new Map(), runs = [];
  const body = { id: "panel-body", active: "files" }, panel = { id: "panel", hidden: true, size: { px: 300 }, children: [body] };
  const stubs = { layout: () => ({ id: "root", children: [panel] }), shared: (k) => store.get(k), setShared: (k, v) => store.set(k, v), run: (...a) => runs.push(a) };
  const { togglePanel } = await load("tabs-md", ["togglePanel"], stubs);
  const cx = { timer: { after() {} } }; // slides only start here
  const press = () => { globalThis.__stubs = stubs; runs.length = 0; togglePanel("panel-notes", cx); return runs.map((r) => r[0]); };
  assert.deepEqual(press(), ["layout.select", "layout.resize", "layout.show"]);
  assert.equal(store.get("panel.slide").show, true);
  store.clear(); panel.hidden = false; // open, on Files
  assert.deepEqual(press(), ["layout.select"]);
  assert.equal(store.has("panel.slide"), false, "switching is instant");
  body.active = "panel-notes";
  press();
  assert.equal(store.get("panel.slide").show, false);
  press();
  assert.equal(store.get("panel.slide").show, true, "turned round");
});

// ---- tabs-md: a finished chat already looked at stays idle after a reload ---------------------------
// The "seen" record lived only in memory, so each reload of tabs-md (Herdr restarts, a mod update)
// put every live chat whose last turn had finished back under Done (2026-12-07).

test("a chat seen as done stays idle when the tab bar starts again", async () => {
  const store = new Map();
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    let shown = "t1";
    const line = `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify({ state: "done", at: 100 })}\n`;
    const shared = {};
    const stubs = {
      exec: async () => ({ stdout: line }),
      home: () => "/h",
      spaces: () => [{ id: "sp", active: true, tabs: [{ id: "t1", active: shown === "t1" }, { id: "t2", active: shown === "t2" }] }],
      setShared: (k, v) => { shared[k] = v; },
      // Seen means shown with Herdr in front (2026-12-09: behind another app it isn't).
      window: () => ({ active: true }),
    };
    const { default: Tabs } = await load("tabs-md", [], stubs);
    const cx = { notify() {} };
    await new Tabs().pollChats(cx); // its tab is shown: seen
    assert.equal(shared["herdr-chat.chats"][0].status, "idle");
    shown = "t2";
    await new Tabs().pollChats(cx); // a fresh copy, as after a reload, with another tab shown
    assert.equal(shared["herdr-chat.chats"][0].status, "idle");
  } finally { globalThis.localStorage = saved; }
});

test("a chat missing from one check keeps its seen record; ten checks without it drop it", async () => {
  const store = new Map();
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    let out = `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify({ state: "done", at: 100 })}\n`;
    const line = out;
    const stubs = {
      exec: async () => ({ stdout: out }), home: () => "/h", setShared() {},
      spaces: () => [{ id: "sp", active: true, tabs: [{ id: "t1", active: true }] }],
      window: () => ({ active: true }), // seen: shown with Herdr in front
    };
    const { default: Tabs } = await load("tabs-md", [], stubs);
    const bar = new Tabs(), cx = { notify() {} };
    await bar.pollChats(cx);
    out = "";
    await bar.pollChats(cx);
    assert.deepEqual(JSON.parse(store.get("chatSeen")), { s1: 100 });
    for (let i = 0; i < 9; i++) await bar.pollChats(cx);
    assert.deepEqual(JSON.parse(store.get("chatSeen")), {});
    out = line;
  } finally { globalThis.localStorage = saved; }
});

// ---- tabs-md: "needs you" — the Dock badge and chats' notifications ---------------------------------
// Herdr notifies for its own agents only; herdr-chat's chats (no pane) never reached Notification
// Center, and nothing set the Dock badge (2026-12-09).

const alertsMod = await load("tabs-md", ["needsYou", "chatAlerts"]);

test("the badge counts Herdr's agents and the chats that need you", () => {
  const agentList = [{ status: "blocked" }, { status: "working" }, { status: "blocked" }];
  const chats = [{ status: "blocked" }, { status: "done" }];
  assert.equal(alertsMod.needsYou(agentList, chats), 3);
  assert.equal(alertsMod.needsYou(null, null), 0);
});

test("a chat that starts waiting alerts once; one already waiting at start doesn't", () => {
  const c = (session, status, at, tab = `t-${session}`) => ({ session, status, at, tab });
  // First check after a (re)start: seeds what's waiting, alerts nothing.
  let r = alertsMod.chatAlerts(undefined, [c("a", "blocked", 1)], null, false);
  assert.deepEqual(r.alerts, []);
  // A new wait elsewhere alerts; the old one doesn't again.
  r = alertsMod.chatAlerts(r.next, [c("a", "blocked", 1), c("b", "blocked", 5)], null, false);
  assert.deepEqual(r.alerts.map((x) => x.session), ["b"]);
  r = alertsMod.chatAlerts(r.next, [c("a", "blocked", 1), c("b", "blocked", 5)], null, false);
  assert.deepEqual(r.alerts, []);
  // The same chat waiting again (a new question, new `at`) alerts again.
  r = alertsMod.chatAlerts(r.next, [c("a", "working", 6), c("b", "blocked", 7)], null, false);
  assert.deepEqual(r.alerts.map((x) => x.session), ["b"]);
});

test("no alert for a chat whose tab is shown in the window in front", () => {
  const seeded = alertsMod.chatAlerts(undefined, [], null, false).next;
  const chat = { session: "a", status: "blocked", at: 3, tab: "t1" };
  assert.deepEqual(alertsMod.chatAlerts(seeded, [chat], "t1", true).alerts, []);
  assert.equal(alertsMod.chatAlerts(seeded, [chat], "t1", false).alerts.length, 1); // window behind
  assert.equal(alertsMod.chatAlerts(seeded, [chat], "t2", true).alerts.length, 1); // another tab shown
});

test("the tab bar notifies for a chat that starts waiting and sets the Dock badge", async () => {
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  try {
    let status = { state: "working", at: 1 };
    const posted = [], badges = [];
    const stubs = {
      exec: async () => ({ stdout: `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify(status)}\n` }),
      home: () => "/h", setShared() {},
      spaces: () => [{ id: "sp", name: "Tools", active: true, tabs: [{ id: "t0", active: true }, { id: "t1", name: "Debug", active: false }] }],
      agents: () => [{ status: "blocked" }],
      window: () => ({ active: true, visible: true, platform: "macos" }),
      notify: (n) => { posted.push(n); return "id"; },
      setBadge: (text) => { badges.push(text); return null; },
    };
    const { default: Tabs } = await load("tabs-md", [], stubs);
    const bar = new Tabs(), cx = { notify() {} };
    await bar.pollChats(cx);
    assert.deepEqual(posted, []);
    assert.deepEqual(badges, ["1"]); // Herdr's own waiting agent
    status = { state: "blocked", at: 2, msg: "Allow Bash?", kind: "permission" };
    await bar.pollChats(cx);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].title, "Tools · Debug needs you");
    assert.equal(posted[0].body, "Allow Bash?");
    assert.deepEqual(posted[0].action, { name: "tab.select", args: { id: "t1" } });
    assert.deepEqual(badges, ["1", "2"]);
    await bar.pollChats(cx);
    assert.equal(posted.length, 1); // once per wait
    assert.deepEqual(badges, ["1", "2"]); // set only when it changes
  } finally { globalThis.localStorage = saved; }
});

test("a chat whose turn finishes alerts once, as 'done'; one seen finishing doesn't", () => {
  const c = (session, status, at, tab = `t-${session}`) => ({ session, status, at, tab });
  let r = alertsMod.chatAlerts(undefined, [c("a", "done", 1)], null, false);
  assert.deepEqual(r.alerts, []); // already done at start
  r = alertsMod.chatAlerts(r.next, [c("a", "working", 2)], null, false);
  r = alertsMod.chatAlerts(r.next, [c("a", "done", 3)], null, false);
  assert.deepEqual(r.alerts.map((x) => [x.session, x.status]), [["a", "done"]]);
  r = alertsMod.chatAlerts(r.next, [c("a", "done", 3)], null, false);
  assert.deepEqual(r.alerts, []); // once per turn
  // Waiting, then finishing the same turn: two alerts, one for each.
  r = alertsMod.chatAlerts(r.next, [c("a", "blocked", 4)], null, false);
  assert.deepEqual(r.alerts.map((x) => x.status), ["blocked"]);
  r = alertsMod.chatAlerts(r.next, [c("a", "done", 5)], null, false);
  assert.deepEqual(r.alerts.map((x) => x.status), ["done"]);
  // Finishing while its tab is shown in front: no alert (and it reads as idle anyway once seen).
  r = alertsMod.chatAlerts(r.next, [c("a", "done", 6, "t1")], "t1", true);
  assert.deepEqual(r.alerts, []);
});

test("the tab bar notifies when a chat's turn finishes in the background", async () => {
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  try {
    let status = { state: "working", at: 1, title: "Fix the badge" };
    const posted = [];
    const stubs = {
      exec: async () => ({ stdout: `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify(status)}\n` }),
      home: () => "/h", setShared() {}, agents: () => [], setBadge: () => null,
      spaces: () => [{ id: "sp", name: "Tools", active: true, tabs: [{ id: "t0", active: true }, { id: "t1", name: "Debug", active: false }] }],
      window: () => ({ active: true, visible: true, platform: "macos" }),
      notify: (n) => { posted.push(n); return "id"; },
    };
    const { default: Tabs } = await load("tabs-md", [], stubs);
    const bar = new Tabs(), cx = { notify() {} };
    await bar.pollChats(cx);
    status = { state: "done", at: 2, title: "Fix the badge" };
    await bar.pollChats(cx);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].title, "Tools · Debug has finished");
    // Not the chat's title (its first message, e.g. "/clear"): no reply text, so a plain line.
    assert.equal(posted[0].body, "Ready for your next message");
    assert.equal(posted[0].level, "success");
    assert.deepEqual(posted[0].action, { name: "tab.select", args: { id: "t1" } });
  } finally { globalThis.localStorage = saved; }
});

test("a chat finishing in the shown tab while Herdr is behind still notifies", async () => {
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  try {
    let status = { state: "working", at: 1, title: "Long job" }, front = false;
    const posted = [];
    const stubs = {
      exec: async () => ({ stdout: `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify(status)}\n` }),
      home: () => "/h", setShared() {}, agents: () => [], setBadge: () => null,
      spaces: () => [{ id: "sp", name: "Tools", active: true, tabs: [{ id: "t1", name: "Debug", active: true }] }],
      window: () => ({ active: front, visible: true, platform: "macos" }),
      notify: (n) => { posted.push(n); return "id"; },
    };
    const { default: Tabs } = await load("tabs-md", [], stubs);
    const bar = new Tabs(), cx = { notify() {} };
    await bar.pollChats(cx);
    status = { state: "done", at: 2, title: "Long job" };
    await bar.pollChats(cx); // its tab is shown, but Herdr is behind another app
    assert.deepEqual(posted.map((n) => n.title), ["Tools · Debug has finished"]);
    front = true;
    await bar.pollChats(cx); // back in front: now it's seen, nothing more is posted
    assert.equal(posted.length, 1);
  } finally { globalThis.localStorage = saved; }
});

test("a finished chat's notification says how Claude's reply opens; a waiting one what it waits for", async () => {
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  try {
    let status = { state: "working", at: 1, title: "/clear", msg: null };
    const posted = [];
    const stubs = {
      exec: async () => ({ stdout: `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify(status)}\n` }),
      home: () => "/h", setShared() {}, agents: () => [], setBadge: () => null,
      spaces: () => [{ id: "sp", name: "Tools", active: true, tabs: [{ id: "t0", active: true }, { id: "t1", name: "Debug", active: false }] }],
      window: () => ({ active: false, visible: true, platform: "macos" }),
      notify: (n) => { posted.push(n); return "id"; },
    };
    const { default: Tabs } = await load("tabs-md", [], stubs);
    const bar = new Tabs(), cx = { notify() {} };
    await bar.pollChats(cx);
    status = { state: "done", at: 2, title: "/clear", msg: "Pushed and merged: PR #20, squashed onto main." };
    await bar.pollChats(cx);
    status = { state: "blocked", at: 3, title: "/clear", msg: null }; // waiting, nothing said
    await bar.pollChats(cx);
    assert.deepEqual(posted.map((n) => n.body), ["Pushed and merged: PR #20, squashed onto main.", "Waiting for you"]);
  } finally { globalThis.localStorage = saved; }
});
