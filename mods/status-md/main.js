import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, props, shared } from "herdr";

// Agents for the status bar: Herdr's own and herdr-chat's chats, which run Claude Code without a
// pane (agents() leaves them out; tabs-md shares them as "herdr-chat.chats"), counted only while
// their tab is open. "needs" counts the ones waiting for the person.
function agentCounts(list, chats, sp) {
  const open = new Set((sp ?? []).flatMap((s) => (s.tabs ?? []).map((t) => t.id)));
  const all = [...(list ?? []), ...(chats ?? []).filter((c) => open.has(c.tab))];
  return { total: all.length, needs: all.filter((a) => a.status === "blocked").length };
}

export default class WorkspaceStatus extends View {
  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const { total, needs } = agentCounts(agents(), shared("herdr-chat.chats"), spaces());
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    // Added: props.bare (the macOS layouts) draws no fill or top line, so the card's shadow above isn't cut off.
    const bare = Boolean(props()?.bare);
    return h_flex().size_full().px(14).gap(16).items_center().when(!bare, el => el.bg(t.chrome).border_t(1).border_color(t.border)).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${total} ${total === 1 ? "agent" : "agents"}`)
        .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))))
      .child(div().flex_1())
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
