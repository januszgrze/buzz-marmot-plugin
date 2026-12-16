// Encrypted chats in Buzz search, and a quick view to jump to one.

const QUICK_VIEW = "jump";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createJump(env) {
  const { ctx, React, h, kit, pageTarget, entries, subscribeEntries, Avatar, Badge, CountBadge, LockIcon, subtle } = env;

  const matching = (list, query) => {
    const wanted = query.trim().toLowerCase();
    const has = (text) => text.toLowerCase().includes(wanted);
    return wanted ? list.filter((item) => has(item.title) || item.names.some(has)) : list;
  };

  ctx.pages.registerSearchSupplement?.({
    id: "chats",
    title: "Encrypted chats",
    search: ({ query, scope, limit }) => {
      const found = matching(entries(), query);
      return {
        items: found.slice(0, limit).map((item) => ({
          id: item.id,
          label: item.title,
          detail: item.invite ? "Invite" : item.hidden ? "Hidden" : item.unread ? `${item.unread} unread` : "Encrypted chat",
          target: { ...pageTarget({ chat: item.id }), scope },
        })),
        ...(found.length > limit ? { status: "Type more of a name to narrow these." } : {}),
      };
    },
    subscribe: subscribeEntries,
  });

  /** The quick view's body: a search field over the active community's chats. */
  function JumpView({ close }) {
    const list = React.useSyncExternalStore(subscribeEntries, () => entriesKey(), () => entriesKey());
    const [query, setQuery] = React.useState("");
    const { SearchField, NavigationItem } = kit() ?? {};
    const found = matching(list, query);
    const open = (item) => {
      close();
      void ctx.navigation.open(pageTarget({ chat: item.id }));
    };
    const field = SearchField
      ? h(SearchField, { value: query, onValueChange: setQuery, label: "Find an encrypted chat", placeholder: "Find an encrypted chat" })
      : h("input", {
          type: "search",
          autoFocus: true,
          value: query,
          "aria-label": "Find an encrypted chat",
          placeholder: "Find an encrypted chat",
          onChange: (event) => setQuery(event.target.value),
        });
    const row = (item) => {
      const trailing =
        item.invite || item.hidden
          ? h(Badge, null, item.invite ? "Invite" : "Hidden")
          : h(CountBadge, { count: item.unread, label: `${item.unread} unread` });
      const icon = h(Avatar, { name: item.title, src: item.src, size: "tiny" });
      return h(
        "li",
        { key: item.id },
        NavigationItem
          ? h(NavigationItem, { label: item.title, icon, trailing, onClick: () => open(item) })
          : h("button", { type: "button", onClick: () => open(item) }, item.title),
      );
    };
    return h(
      "form",
      {
        role: "search",
        style: { display: "grid", gap: "var(--space-2)" },
        onSubmit: (event) => {
          event.preventDefault();
          if (found[0]) open(found[0]);
        },
      },
      field,
      found.length
        ? h("ul", { "aria-label": "Encrypted chats", style: { listStyle: "none", margin: 0, padding: 0 } }, found.slice(0, 50).map(row))
        : h(
            "p",
            { className: "text-body-sm", style: { ...subtle, margin: 0, display: "flex", alignItems: "center", gap: "var(--space-2)" } },
            h(LockIcon, { size: "0.875rem" }),
            list.length ? "No encrypted chats match." : "No encrypted chats here yet.",
          ),
    );
  }
  // A stable snapshot: the same array until something it reads changes.
  let lastList = [];
  let lastSig = "";
  function entriesKey() {
    const list = entries();
    const sig = list.map((item) => `${item.id}:${item.title}:${item.names.join(",")}:${item.unread}:${item.invite}:${item.hidden}:${item.src ?? ""}`).join("|");
    if (sig !== lastSig) {
      lastSig = sig;
      lastList = list;
    }
    return lastList;
  }

  const openJump = () => ctx.pages.openQuickView?.(QUICK_VIEW);
  if (typeof ctx.pages.registerQuickView === "function") {
    ctx.pages.registerQuickView({ id: QUICK_VIEW, title: "Jump to an encrypted chat", component: JumpView });
    try {
      ctx.reflect.get("shortcuts")?.register?.({
        id: "jump-to-chat",
        title: "Jump to an encrypted chat",
        binding: { key: "k", mod: true, shift: true },
        run: openJump,
      });
    } catch {}
  }
  return { JumpView, openJump };
}
