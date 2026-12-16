// Per-message actions for encrypted chats, in the "…" menu of Buzz's own
// message rows: mark unread or read, and forward to another encrypted chat.
// Buzz adds Copy message itself; its Copy link and Forward need a Buzz
// channel, so they stay off for these rows.

/** A forwarded message's text: who wrote it, then the message quoted. */
export const forwardText = (author, text) =>
  `Forwarded from ${author}:\n\n${text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n")}`;

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createMessageActions(env) {
  const { ctx, React, h, kit, Svg, Avatar, Button, toast, subtle, danger, prefs, activeCommunity, inView, useProfiles, buzzOf, chatTitle, avatarSrc } = env;

  // Buzz's Tabler mail, mail-opened and arrow-forward-up at menu size.
  const MailIcon = () =>
    h(Svg, { size: 16 }, h("path", { d: "M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10zM3 7l9 6l9 -6" }));
  const MailOpenedIcon = () =>
    h(Svg, { size: 16 }, h("path", { d: "M3 9l9 6l9 -6l-9 -6l-9 6M21 9v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10M3 19l6 -6M15 13l6 6" }));
  const ForwardIcon = () => h(Svg, { size: 16 }, h("path", { d: "M15 14l4 -4l-4 -4M19 10h-11a4 4 0 1 0 0 8h1" }));

  const ITEM = '[role="menuitem"]:not([data-disabled]):not([aria-disabled="true"])';
  // The menu unmounts once its exit ends; a dialog opened before then would
  // have its focus taken back by the menu's trigger.
  const whenClosed = (menu, run, frames = 30) =>
    !menu?.isConnected || !frames ? run() : requestAnimationFrame(() => whenClosed(menu, run, frames - 1));

  /** Rows for Buzz's message menu, whose Base UI items a plugin can't import:
   * they copy `buzz-menu-item`, and carry the menu's arrow keys across. */
  function MenuRows({ children }) {
    const ref = React.useRef(null);
    React.useEffect(() => {
      const menu = ref.current?.closest('[role="menu"]');
      if (!menu) return undefined;
      const keys = (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const items = [...menu.querySelectorAll(ITEM)];
        const at = items.indexOf(document.activeElement);
        const next = items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
        if (at < 0 || !next || !(ref.current.contains(items[at]) || ref.current.contains(next))) return;
        event.preventDefault();
        event.stopPropagation();
        next.focus({ preventScroll: true });
      };
      menu.addEventListener("keydown", keys, true);
      return () => menu.removeEventListener("keydown", keys, true);
    }, []);
    return h("div", { ref, role: "none", style: { display: "contents" } }, children);
  }

  function MenuRow({ icon, label, onSelect }) {
    const [lit, setLit] = React.useState(false);
    const run = (event) => {
      const menu = event.currentTarget.closest('[role="menu"]');
      // Escape is the one way to close Base UI's menu from outside its items.
      event.currentTarget.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      whenClosed(menu, onSelect);
    };
    return h(
      "div",
      {
        role: "menuitem",
        tabIndex: -1,
        className: "buzz-menu-item",
        "data-highlighted": lit ? "" : undefined,
        onPointerEnter: (event) => event.currentTarget.focus({ preventScroll: true }),
        // Focus stays in the menu, which closes when focus leaves it.
        onPointerLeave: (event) => event.currentTarget.closest('[role="menu"]')?.focus({ preventScroll: true }),
        onFocus: () => setLit(true),
        onBlur: () => setLit(false),
        onClick: run,
        onKeyDown: (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          run(event);
        },
      },
      h("span", { className: "buzz-menu-icon", "aria-hidden": true }, h(icon)),
      label,
    );
  }

  /** The message's items in its "…" menu. */
  function MessageMenu({ groupId, message, unread, forward }) {
    const session = () => env.session;
    return h(
      MenuRows,
      null,
      unread
        ? h(MenuRow, { icon: MailOpenedIcon, label: "Mark as read", onSelect: () => void session()?.markRead(groupId, true) })
        : h(MenuRow, { icon: MailIcon, label: "Mark as unread", onSelect: () => session()?.markUnread(groupId, message.id) }),
      kit()?.Dialog &&
        message.text &&
        h(MenuRow, { icon: ForwardIcon, label: "Forward message", onSelect: () => forward(message) }),
    );
  }

  const option = {
    display: "flex",
    alignItems: "center",
    gap: "var(--space-2)",
    width: "100%",
    minHeight: "var(--size-row, 2.25rem)",
    padding: "var(--space-1) var(--space-2)",
    border: 0,
    borderRadius: "var(--radius-control)",
    background: "transparent",
    color: "var(--text-standard)",
    font: "inherit",
    textAlign: "start",
    cursor: "default",
  };

  /** Forwards one message to another encrypted chat. Buzz channels aren't
   * offered: the text stays inside Marmot's encryption. */
  function ForwardDialog({ state, from, message, author, relay, onClose }) {
    const { Dialog } = kit() ?? {};
    const [target, setTarget] = React.useState(null);
    const [pending, setPending] = React.useState(false);
    const [error, setError] = React.useState(null);
    const community = React.useSyncExternalStore(ctx.relay.subscribe, activeCommunity);
    const { untagged } = React.useSyncExternalStore(prefs.subscribe, prefs.get);
    const invited = new Set(state.invites.map((invite) => invite.id));
    const chats = state.chats.filter(
      (chat) => chat.id !== from && !chat.pending && !invited.has(chat.id) && inView(chat, community, untagged),
    );
    const others = (chat) => (state.members[chat.id] ?? []).map((member) => buzzOf(state, member));
    const profiles = useProfiles(relay, [...new Set(chats.flatMap(others))]);
    if (!Dialog) return null;
    const title = (chat) => chatTitle(state, chat, profiles);
    const send = async () => {
      const chat = chats.find((it) => it.id === target);
      if (!chat) return;
      setPending(true);
      setError(null);
      const problem = env.session
        ? await env.session.send(chat.id, forwardText(author, message.text))
        : "Marmot is not ready yet.";
      setPending(false);
      if (problem) return setError(problem);
      toast(`Forwarded to ${title(chat)}`);
      onClose();
    };
    return h(
      Dialog,
      {
        open: true,
        onOpenChange: (open) => !open && !pending && onClose(),
        title: "Forward message",
        description: "Only people in the encrypted chat you pick can read it.",
        preventClose: pending,
        actions: h(
          React.Fragment,
          null,
          h(Button, { onClick: onClose, disabled: pending }, "Cancel"),
          h(Button, { variant: "prominent", disabled: !target, loading: pending, onClick: () => void send() }, "Forward"),
        ),
      },
      h(
        "blockquote",
        {
          className: "text-body-sm",
          style: {
            ...subtle,
            margin: "0 0 var(--space-3)",
            paddingInlineStart: "var(--space-3)",
            borderInlineStart: "2px solid var(--border-standard)",
            display: "-webkit-box",
            WebkitLineClamp: 3,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            whiteSpace: "pre-wrap",
          },
        },
        message.text,
      ),
      chats.length
        ? h(
            "div",
            {
              role: "radiogroup",
              "aria-label": "Encrypted chats",
              style: { display: "grid", gap: "var(--space-half, 2px)", maxHeight: "18rem", overflowY: "auto" },
            },
            chats.map((chat) => {
              const first = others(chat)[0];
              const picked = chat.id === target;
              return h(
                "button",
                {
                  key: chat.id,
                  type: "button",
                  role: "radio",
                  "aria-checked": picked,
                  disabled: pending,
                  className: "text-body-sm",
                  onClick: () => setTarget(chat.id),
                  style: { ...option, background: picked ? "var(--affordance-popover-selected, var(--interaction-row-hover))" : option.background },
                },
                h(Avatar, { name: title(chat), src: first ? avatarSrc(relay, profiles.get(first)?.picture) : undefined, size: "small" }),
                h("span", { style: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, title(chat)),
              );
            }),
          )
        : h("p", { className: "text-body-sm", style: { ...subtle, margin: 0 } }, "You have no other encrypted chats here."),
      error && h("p", { role: "alert", className: "text-body-sm", style: danger }, error),
    );
  }
  return { MessageMenu, ForwardDialog };
}
