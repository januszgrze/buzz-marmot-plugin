// One chat menu, as items for Buzz's `ui.Menu` or for the plugin's own DOM
// menu (src/sidebar/menu.js) on hosts without it. Items are
// `{ label, icon?, tone?, disabled?, onSelect }`, `{ kind: "submenu", label,
// icon?, items }` or `{ kind: "separator" }`; `icon` names a MENU_GLYPHS glyph.

/** Mark as read, or Mark as unread from the chat's latest message (`latestId`):
 * the same device-local mark as a message's own "…" menu
 * (src/marmot/unread.js), so both menus show one state. */
export function readStateItem(chat, latestId, session) {
  return chat.unread > 0
    ? { label: "Mark as read", icon: "mailOpened", onSelect: () => void session()?.markRead(chat.id, true) }
    : { label: "Mark as unread", icon: "mail", disabled: !latestId, onSelect: () => session()?.markUnread(chat.id, latestId) };
}

/** Drops falsy items and separators that would lead, trail or double up. */
export function tidy(items) {
  const out = [];
  for (const item of items) {
    if (!item) continue;
    if (item.kind === "separator" && (!out.length || out.at(-1).kind === "separator")) continue;
    out.push(item);
  }
  if (out.at(-1)?.kind === "separator") out.pop();
  return out;
}

/** For `ui.Menu`, which draws no icons. Hosts without `menuItemKinds` show
 * every item as a plain action, so a submenu becomes its last choice. */
export function kitItems(items, kinds) {
  const plain = ({ icon, ...item }) => item;
  return tidy(items).flatMap((item) => {
    if (item.kind === "separator") return kinds ? [item] : [];
    if (item.kind === "submenu")
      return kinds ? [{ ...plain(item), items: item.items.map(plain) }] : [{ ...plain(item.items.at(-1)), label: item.label }];
    return [plain(item)];
  });
}

/** For `openMenu`. */
export function menuEntries(items) {
  return tidy(items).map((item) => {
    if (item.kind === "separator") return item;
    if (item.kind === "submenu")
      return { kind: "submenu", label: item.label, icon: item.icon, items: item.items.map((it) => ({ label: it.label, run: it.onSelect })) };
    // Buzz's markup calls the plugin API's `destructive` tone `danger`.
    const tone = item.tone === "destructive" ? "danger" : undefined;
    return { kind: "item", label: item.label, icon: item.icon, disabled: item.disabled, tone, run: item.onSelect };
  });
}
