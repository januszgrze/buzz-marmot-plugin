// The conversation header's Members popover and chat menu, in Buzz's own
// Popover, Menu, Dialog and AlertDialog. Without Popover there is no Members
// button; without Menu the chat menu is the plugin's own DOM menu.
import { NEW_CHAT } from "../shared/constants.js";
import { chatLink } from "../shared/hooks.js";
import { shownUnread } from "../marmot/rows.js";
import { openMenu } from "../sidebar/menu.js";
import { kitItems, menuEntries } from "./menu-items.js";

const MUTES = [
  { label: "For 1 hour", duration: "1h", ms: 3_600_000 },
  { label: "For 8 hours", duration: "8h", ms: 8 * 3_600_000 },
  { label: "For 1 day", duration: "1d", ms: 86_400_000 },
  { label: "Until I turn it back on", duration: "forever", ms: 0 },
];

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createChatActions(env) {
  const { ctx, React, h, kit, store, prefs, setUnreadMark, setClosed, pageTarget, Svg, Avatar, Button, DotsIcon, toolbarLook, mutedChats, isMuted, setMuted, copy, toast, subtle, danger } = env;

  const UsersIcon = () =>
    h(
      Svg,
      { size: 16 },
      h("path", { d: "M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2M16 3.13a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0 -3 -3.85" }),
    );

  /** Everyone in the chat, as Buzz lists people. */
  function MemberList({ people, me }) {
    const { IdentityRow } = kit() ?? {};
    return h(
      "ul",
      { "aria-label": "Members", style: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "var(--space-1)" } },
      people.map((person) =>
        h(
          "li",
          { key: person.id },
          IdentityRow
            ? h(IdentityRow, {
                pubkey: person.id,
                name: person.name,
                picture: person.src,
                detail: person.id === me ? "You" : undefined,
              })
            : h(
                "span",
                { className: "text-body-sm", style: { display: "flex", alignItems: "center", gap: "var(--space-2)" } },
                h(Avatar, { name: person.name, src: person.src, size: "small" }),
                person.id === me ? `${person.name} (you)` : person.name,
              ),
        ),
      ),
    );
  }

  function MembersButton({ people, me }) {
    const Popover = kit()?.Popover;
    if (!Popover) return null;
    const label = `Members (${people.length})`;
    return h(Popover, { "aria-label": label, icon: h(UsersIcon), title: label, align: "end" }, h(MemberList, { people, me }));
  }

  /** View chat details: who is in it and where it lives, in Buzz's Dialog. */
  function Details({ chat, title, people, me, onClose }) {
    const Dialog = kit()?.Dialog;
    if (!Dialog) return null;
    const heading = { margin: 0, ...subtle };
    return h(
      Dialog,
      {
        open: true,
        onOpenChange: (open) => !open && onClose(),
        title,
        description: "End-to-end encrypted with Marmot: only the people in it can read its messages.",
        actions: h(Button, { variant: "prominent", onClick: onClose }, "Done"),
      },
      h(
        "div",
        { className: "text-body-sm", style: { display: "grid", gap: "var(--space-3)" } },
        chat.community &&
          h(
            "p",
            { style: { margin: 0 } },
            h("span", { style: subtle }, "Community: "),
            chat.community.replace(/^wss?:\/\//, ""),
          ),
        h("h3", { className: "text-label", style: heading }, `Members (${people.length})`),
        h(MemberList, { people, me }),
      ),
    );
  }

  /** Buzz's menu markup on hosts without `ui.Menu`. */
  function FallbackMenu({ items, title }) {
    const wrap = React.useRef(null);
    const close = React.useRef(null);
    const button = () => wrap.current?.querySelector("button");
    React.useLayoutEffect(() => toolbarLook(button()));
    React.useEffect(() => () => close.current?.(false), []);
    const toggle = () => {
      if (close.current) return close.current(true);
      const anchor = button();
      if (anchor)
        close.current = openMenu(anchor, title, menuEntries(items), () => {
          close.current = null;
        });
    };
    return h(
      "span",
      { ref: wrap, style: { display: "inline-flex" } },
      h(Button, { variant: "ghost", "aria-label": `${title} options`, title: "Chat options", onClick: toggle, children: h(DotsIcon) }),
    );
  }

  /** Asks before leaving or declining: Buzz's AlertDialog. */
  function Confirm({ ask, onClose }) {
    const { AlertDialog, Dialog } = kit() ?? {};
    const [pending, setPending] = React.useState(false);
    const [error, setError] = React.useState(null);
    if (!ask) return null;
    const run = async () => {
      setPending(true);
      setError(null);
      const problem = await ask.run();
      setPending(false);
      if (problem) setError(problem);
      else onClose();
    };
    const props = {
      open: true,
      onOpenChange: (open) => !open && !pending && onClose(),
      title: ask.title,
      description: ask.description,
      actions: h(
        React.Fragment,
        null,
        h(Button, { onClick: onClose, disabled: pending }, "Cancel"),
        h(Button, { variant: ask.variant ?? "destructive", loading: pending, onClick: () => void run() }, ask.action),
      ),
    };
    const body = error && h("p", { role: "alert", className: "text-body-sm", style: danger }, error);
    if (AlertDialog) return h(AlertDialog, { ...props, pending }, body);
    return Dialog ? h(Dialog, { ...props, size: "compact", preventClose: pending }, body) : null;
  }

  /** Renames the chat for everyone in it: Buzz's Dialog and Field. */
  function Rename({ chat, title, onClose }) {
    const { Dialog, Field, Input } = kit() ?? {};
    const [name, setName] = React.useState(chat.name === "Untitled chat" ? title : chat.name);
    const [pending, setPending] = React.useState(false);
    const [error, setError] = React.useState(null);
    const formId = React.useId();
    const save = async () => {
      const next = name.trim();
      if (!next) return setError("Enter a name.");
      setPending(true);
      setError(null);
      const problem = await env.session?.rename(chat.id, next.slice(0, 80));
      setPending(false);
      if (problem === null) {
        toast("Chat renamed");
        onClose();
      } else if (problem?.includes("not_group_admin")) setError("Only the chat's admins can rename it.");
      else setError(problem ?? "Marmot is not ready yet.");
    };
    return h(
      Dialog,
      {
        open: true,
        onOpenChange: (open) => !open && !pending && onClose(),
        title: "Rename chat",
        description: "Everyone in the chat sees the new name.",
        size: "compact",
        preventClose: pending,
        dismissOnOutsideClick: false,
        actions: h(
          React.Fragment,
          null,
          h(Button, { onClick: onClose, disabled: pending }, "Cancel"),
          h(Button, { variant: "prominent", type: "submit", form: formId, loading: pending }, "Rename"),
        ),
      },
      h(
        "form",
        {
          id: formId,
          onSubmit: (event) => {
            event.preventDefault();
            void save();
          },
        },
        h(Field, { label: "Name", error }, h(Input, { value: name, onValueChange: setName, maxLength: 80, disabled: pending })),
      ),
    );
  }

  /** The header's chat menu, after Buzz's conversation menu: details, mute,
   * read state, link, rename, close, hide, leave. */
  function ChatMenu({ chat, title, invited, people, me }) {
    const ui = kit();
    React.useSyncExternalStore(mutedChats.subscribe, mutedChats.get);
    const { unreadMarks } = React.useSyncExternalStore(prefs.subscribe, prefs.get);
    const [dialog, setDialog] = React.useState(null);
    const session = () => env.session;
    const report = async (work, done) => {
      const problem = await work();
      if (problem) toast(problem, "error");
      else if (done) toast(done);
    };
    const npub = store.get().account?.npub;
    const leavePage = () => void ctx.navigation.open(pageTarget(NEW_CHAT));
    // The chat leaves the list, so the page moves on to New chat.
    const away = (work) => async () => {
      const problem = session() ? await work(session()) : "Marmot is not ready yet.";
      if (!problem) leavePage();
      return problem;
    };
    const muteItems = MUTES.map((mute) => ({
      label: mute.label,
      onSelect: () =>
        void report(async () => {
          const problem = session() ? await session().mute(chat.id, mute.duration) : "Marmot is not ready yet.";
          if (!problem) setMuted(chat.id, mute.ms ? Date.now() + mute.ms : 0);
          return problem;
        }, `Muted ${title}`),
    }));
    const confirm = (ask) => () => setDialog({ kind: "confirm", ...ask });
    const items = [
      { label: "View chat details", icon: "info", onSelect: () => setDialog({ kind: "details" }) },
      { kind: "separator" },
      !invited &&
        (isMuted(chat.id)
          ? {
              label: "Unmute",
              icon: "bell",
              onSelect: () =>
                void report(async () => {
                  const problem = session() ? await session().unmute(chat.id) : "Marmot is not ready yet.";
                  if (!problem) setMuted(chat.id, null);
                  return problem;
                }, `Unmuted ${title}`),
            }
          : { kind: "submenu", label: "Mute", icon: "bellOff", items: muteItems }),
      !invited &&
        (shownUnread(chat, unreadMarks)
          ? { label: "Mark as read", icon: "mailOpened", onSelect: () => void session()?.markRead(chat.id) }
          : { label: "Mark as unread", icon: "mail", onSelect: () => setUnreadMark(chat.id, true) }),
      {
        label: "Copy link",
        icon: "link",
        onSelect: () => void copy(chatLink(chat.id), "Link copied").catch(() => toast("Couldn't copy the link.", "error")),
      },
      !invited && { label: "Rename…", icon: "pencil", onSelect: () => setDialog({ kind: "rename" }) },
      {
        label: "Copy my Marmot ID",
        icon: "copy",
        disabled: !npub,
        onSelect: () => void copy(npub, "Copied your Marmot ID").catch(() => {}),
      },
      !invited && {
        label: "Close conversation",
        icon: "x",
        onSelect: () => {
          setClosed(chat.id, chat.at);
          leavePage();
        },
      },
      { kind: "separator" },
      !invited && {
        label: "Hide conversation…",
        icon: "eyeOff",
        onSelect: confirm({
          title: `Hide ${title}?`,
          description:
            "It leaves your sidebar on this device, and new messages don't bring it back or notify you. Messages and membership are kept. Open it from Hidden conversations in the Encrypted messages menu to show it again.",
          action: "Hide",
          variant: "prominent",
          run: away((it) => it.archive(chat.id)),
        }),
      },
      invited
        ? {
            label: "Decline invite…",
            icon: "logout",
            tone: "destructive",
            onSelect: confirm({
              title: "Decline this invite?",
              description: "You won't join the chat, and someone has to invite you again.",
              action: "Decline",
              run: away((it) => it.decline(chat.id)),
            }),
          }
        : {
            label: "Leave chat…",
            icon: "logout",
            tone: "destructive",
            onSelect: confirm({
              title: `Leave ${title}?`,
              description: "You stop getting its messages, and someone has to invite you again.",
              action: "Leave",
              run: away(async (it) => {
                const problem = await it.leave(chat.id);
                if (problem?.includes("deplete group admins"))
                  return "You're this chat's only admin, so you can't leave it yet.";
                if (problem?.includes("admin_policy"))
                  return "You're an admin of this chat, so you can't leave it yet.";
                return problem;
              }),
            }),
          },
    ];
    const close = () => setDialog(null);
    return h(
      React.Fragment,
      null,
      ui?.Menu
        ? h(ui.Menu, { items: kitItems(items, ui.menuItemKinds === true), "aria-label": `${title} options`, align: "end", tooltip: "Chat options" })
        : h(FallbackMenu, { items, title }),
      dialog?.kind === "details" && h(Details, { chat, title, people, me, onClose: close }),
      dialog?.kind === "rename" && h(Rename, { chat, title, onClose: close }),
      dialog?.kind === "confirm" && h(Confirm, { ask: dialog, onClose: close }),
    );
  }
  return { MembersButton, ChatMenu, Confirm, UsersIcon };
}
