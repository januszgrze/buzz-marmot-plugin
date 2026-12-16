// Per-message actions for encrypted chats. Where Buzz shows its own message
// toolbar, the plugin's items join its "…" menu; where it doesn't (seen on
// Buzz 1.0.6), the plugin draws that toolbar and menu in Buzz's markup. Buzz's
// Copy link and Forward need a Buzz channel, so they stay off for these rows.
import { MENU_GLYPHS, openMenu } from "../sidebar/menu.js";

/** A forwarded message's text: who wrote it, then the message quoted. */
export const forwardText = (author, text) =>
  `Forwarded from ${author}:\n\n${text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n")}`;

// Buzz's Tabler mail, mail-opened, arrow-forward-up and dots.
export const GLYPHS = {
  mail: ["M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10z", "M3 7l9 6l9 -6"],
  mailOpened: ["M3 9l9 6l9 -6l-9 -6l-9 6", "M21 9v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10", "M3 19l6 -6", "M15 13l6 6"],
  forward: ["M15 14l4 -4l-4 -4", "M19 10h-11a4 4 0 1 0 0 8h1"],
  dots: ["M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0", "M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0", "M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"],
  copy: MENU_GLYPHS.copy,
};

/** Whether Buzz's own toolbar in `frame` is on screen: open as a popover, or
 * laid out visibly where it doesn't float. */
export function nativeShown(frame) {
  const bar = frame?.querySelector("[data-message-actions]");
  if (!bar) return false;
  try {
    if (bar.matches(":popover-open")) return true;
  } catch {}
  const style = globalThis.getComputedStyle?.(bar);
  return !!style && style.opacity !== "0" && style.visibility !== "hidden" && style.display !== "none";
}

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createMessageActions(env) {
  const { ctx, React, h, kit, Svg, Avatar, Button, toast, copy, subtle, danger, prefs, activeCommunity, inView, useProfiles, buzzOf, chatTitle, avatarSrc } = env;

  const drawn = (paths, size = 16) => () => h(Svg, { size }, paths.map((d) => h("path", { key: d, d })));
  const MailIcon = drawn(GLYPHS.mail);
  const MailOpenedIcon = drawn(GLYPHS.mailOpened);
  const ForwardIcon = drawn(GLYPHS.forward);
  const DotsIcon = drawn(GLYPHS.dots, "1em");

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

  /** Buzz's IconButton markup (ghost, small), which the plugin kit doesn't offer
   * on every host. */
  function ToolButton({ label, icon, onClick, buttonRef, ...rest }) {
    return h(
      "button",
      {
        ...rest,
        ref: buttonRef,
        type: "button",
        "data-buzz-ui": "",
        className: "buzz-button",
        "data-variant": "ghost",
        "data-size": "sm",
        "data-button-shape": "icon",
        "data-icon-variant": "ghost",
        "data-icon-shape": "control",
        "data-icon-size": "sm",
        "aria-label": label,
        title: label,
        onClick,
      },
      h("span", { className: "buzz-button-label" }, h(icon)),
    );
  }

  const copyMessage = (text) =>
    copy(text, "Message copied").catch(() => toast("Couldn’t copy. Try again from the message menu.", "error"));

  /** The fallback "…" menu: Buzz's order, without the link it can't make. */
  const menuEntries = ({ groupId, message, unread, forward }) =>
    [
      { kind: "item", label: "Copy message", icon: GLYPHS.copy, run: () => void copyMessage(message.text) },
      unread
        ? { kind: "item", label: "Mark as read", icon: GLYPHS.mailOpened, run: () => void env.session?.markRead(groupId, true) }
        : { kind: "item", label: "Mark as unread", icon: GLYPHS.mail, run: () => env.session?.markUnread(groupId, message.id) },
      kit()?.Dialog &&
        message.text && { kind: "item", label: "Forward message", icon: GLYPHS.forward, run: () => forward(message) },
    ].filter(Boolean);

  /** The toolbar Buzz floats over a hovered message, at its place: above the
   * message's top edge, overlapping it, ending at its far side. */
  function FallbackBar({ actions, place, tools, setOpen }) {
    const more = React.useRef(null);
    const close = React.useRef(null);
    const toggle = () => {
      if (close.current) return close.current(true);
      setOpen(true);
      close.current = openMenu(more.current, "message", menuEntries(actions), () => {
        close.current = null;
        setOpen(false);
      });
    };
    React.useEffect(() => () => close.current?.(false), []);
    return h(
      "div",
      {
        role: "group",
        "aria-label": "Message actions",
        "data-buzz-ui": "",
        className: "buzz-menu-popup",
        style: {
          position: "absolute",
          top: place.top,
          right: `calc(${place.right}px - var(--space-2))`,
          transform: "translateY(calc(-100% + var(--space-2)))",
          zIndex: 3,
          display: "flex",
          alignItems: "center",
          gap: "var(--space-half)",
          padding: "var(--space-half)",
          minWidth: 0,
          maxHeight: "none",
          overflow: "visible",
          userSelect: "none",
          "--floating-radius": "var(--radius-control)",
          "--floating-inset": "var(--space-half)",
        },
      },
      tools?.(setOpen),
      h(ToolButton, { label: "More message actions", icon: DotsIcon, buttonRef: more, "aria-haspopup": "menu", onClick: toggle }),
    );
  }

  // Whether Buzz's own toolbar shows on hover: unknown until a message is
  // hovered, then remembered; once seen, the plugin never draws its own.
  let native;
  const CHECK_MS = 300;

  /** Where the message's bubble sits in its row, for what the plugin adds
   * beside it: from the row's start, or its end for your own bubbles. */
  function useEdges(ref, measure) {
    const [edges, setEdges] = React.useState(null);
    React.useLayoutEffect(() => {
      const frame = ref.current;
      if (!measure || !frame) return undefined;
      const read = () => {
        const anchor = frame.querySelector("[data-message-action-anchor]");
        if (!anchor) return;
        const box = frame.getBoundingClientRect();
        const at = anchor.getBoundingClientRect();
        const end = !!frame.querySelector("[data-viewer-message]");
        setEdges((now) => {
          const next = { start: Math.round(at.left - box.left), end: Math.round(box.right - at.right), own: end };
          return now && now.start === next.start && now.end === next.end && now.own === next.own ? now : next;
        });
      };
      read();
      const observer = typeof ResizeObserver === "function" ? new ResizeObserver(read) : null;
      observer?.observe(frame);
      return () => observer?.disconnect();
    }, [measure]);
    return edges;
  }

  const beside = (edges, order) => ({
    order,
    display: "flex",
    justifyContent: edges?.own ? "flex-end" : "flex-start",
    paddingInlineStart: edges && !edges.own ? edges.start : 0,
    paddingInlineEnd: edges?.own ? edges.end : 0,
  });

  /** A message row, with the plugin's toolbar where Buzz shows none, and
   * what the plugin adds around the message: `above` it (a reply's quote)
   * and `below` it (reactions). */
  function MessageFrame({ actions, tools, above, below, children }) {
    const ref = React.useRef(null);
    const [near, setNear] = React.useState(false);
    const [open, setOpen] = React.useState(false);
    const [own, setOwn] = React.useState(false);
    const [place, setPlace] = React.useState(null);
    const shown = !!actions && own && (near || open);
    const edges = useEdges(ref, !!(above || below));
    // Buzz's row holds its day divider and the message; flattening it lets a
    // quote sit between the two.
    React.useLayoutEffect(() => {
      const row = ref.current?.querySelector(":scope > [data-message-id]");
      const message = row?.lastElementChild;
      if (!row || !message) return undefined;
      row.style.display = above ? "contents" : "";
      message.style.order = above ? "2" : "";
      return () => {
        row.style.display = "";
        message.style.order = "";
      };
    }, [!!above]);
    React.useEffect(() => {
      if (!near || !actions || native === true) return undefined;
      if (native === false) setOwn(true);
      const timer = setTimeout(() => {
        native = nativeShown(ref.current);
        setOwn(!native);
      }, CHECK_MS);
      return () => clearTimeout(timer);
    }, [near]);
    React.useLayoutEffect(() => {
      if (!shown) return;
      const frame = ref.current;
      const anchor =
        frame.querySelector("[data-message-action-anchor]") ?? frame.querySelector("[data-message-attachments] > *");
      if (!anchor) {
        setPlace(null);
        return;
      }
      const box = frame.getBoundingClientRect();
      const at = anchor.getBoundingClientRect();
      setPlace({ top: at.top - box.top, right: box.right - at.right });
    }, [shown]);
    return h(
      "div",
      {
        ref,
        style: { position: "relative", ...(above && { display: "flex", flexDirection: "column" }) },
        onPointerEnter: () => setNear(true),
        onPointerLeave: () => setNear(false),
        onFocus: () => setNear(true),
        onBlur: (event) => !event.currentTarget.contains(event.relatedTarget) && setNear(false),
      },
      children,
      above && h("div", { style: beside(edges, 1) }, above),
      below && h("div", { style: beside(edges, 3) }, below),
      shown && place && h(FallbackBar, { actions, place, tools, setOpen }),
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
  return { MessageMenu, MessageFrame, ToolButton, ForwardDialog };
}
