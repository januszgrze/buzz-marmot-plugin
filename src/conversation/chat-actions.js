// The conversation header's Members popover and chat menu, in Buzz's own
// Popover, Menu, Dialog and AlertDialog. Hosts without them show neither.
import { NEW_CHAT } from "../shared/constants.js";

const MUTES = [
  { label: "For 1 hour", duration: "1h", ms: 3_600_000 },
  { label: "For 8 hours", duration: "8h", ms: 8 * 3_600_000 },
  { label: "For 1 day", duration: "1d", ms: 86_400_000 },
  { label: "Until I turn it back on", duration: "forever", ms: 0 },
];

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createChatActions(env) {
  const { ctx, React, h, kit, store, pageTarget, Svg, Avatar, Button, mutedChats, isMuted, setMuted, copy, toast, danger } = env;

  const UsersIcon = () =>
    h(
      Svg,
      { size: 16 },
      h("path", { d: "M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2M16 3.13a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0 -3 -3.85" }),
    );

  /** Everyone in the chat, as Buzz lists people. */
  function MembersButton({ people, me }) {
    const { Popover, IdentityRow } = kit() ?? {};
    if (!Popover) return null;
    const label = `Members (${people.length})`;
    return h(
      Popover,
      { "aria-label": label, icon: h(UsersIcon), title: label, align: "end" },
      h(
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
      ),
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
        h(Button, { variant: "destructive", loading: pending, onClick: () => void run() }, ask.action),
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

  /** The header's chat menu: read state, mute, rename, archive, leave. */
  function ChatMenu({ chat, title, invited }) {
    const ui = kit();
    const Menu = ui?.Menu;
    React.useSyncExternalStore(mutedChats.subscribe, mutedChats.get);
    const [dialog, setDialog] = React.useState(null);
    if (!Menu) return null;
    const kinds = ui.menuItemKinds === true;
    const session = () => env.session;
    const report = async (work, done) => {
      const problem = await work();
      if (problem) toast(problem, "error");
      else if (done) toast(done);
    };
    const npub = store.get().account?.npub;
    // The chat leaves the list, so the page moves on to New chat.
    const away = (work) => async () => {
      const problem = session() ? await work(session()) : "Marmot is not ready yet.";
      if (!problem) void ctx.navigation.open(pageTarget(NEW_CHAT));
      return problem;
    };
    const muted = isMuted(chat.id);
    const muteItems = MUTES.map((mute) => ({
      label: mute.label,
      onSelect: () =>
        void report(async () => {
          const problem = session() ? await session().mute(chat.id, mute.duration) : "Marmot is not ready yet.";
          if (!problem) setMuted(chat.id, mute.ms ? Date.now() + mute.ms : 0);
          return problem;
        }, `Muted ${title}`),
    }));
    const items = [
      !invited && {
        label: "Mark as read",
        disabled: !chat.unread,
        onSelect: () => void session()?.markRead(chat.id),
      },
      !invited &&
        (muted
          ? {
              label: "Unmute notifications",
              onSelect: () =>
                void report(async () => {
                  const problem = session() ? await session().unmute(chat.id) : "Marmot is not ready yet.";
                  if (!problem) setMuted(chat.id, null);
                  return problem;
                }, `Unmuted ${title}`),
            }
          : kinds
            ? { kind: "submenu", label: "Mute notifications", items: muteItems }
            : { ...muteItems[3], label: "Mute notifications" }),
      !invited && { label: "Rename…", onSelect: () => setDialog({ kind: "rename" }) },
      kinds && { kind: "separator" },
      {
        label: "Copy my Marmot ID",
        disabled: !npub,
        onSelect: () => void copy(npub, "Copied your Marmot ID").catch(() => {}),
      },
      kinds && { kind: "separator" },
      !invited && {
        label: "Archive",
        onSelect: () => void report(away((it) => it.archive(chat.id)), `Archived ${title}`),
      },
      invited
        ? {
            label: "Decline invite…",
            tone: "destructive",
            onSelect: () =>
              setDialog({
                kind: "confirm",
                title: "Decline this invite?",
                description: "You won't join the chat, and someone has to invite you again.",
                action: "Decline",
                run: away((it) => it.decline(chat.id)),
              }),
          }
        : {
            label: "Leave chat…",
            tone: "destructive",
            onSelect: () =>
              setDialog({
                kind: "confirm",
                title: `Leave ${title}?`,
                description: "You stop getting its messages, and someone has to invite you again.",
                action: "Leave",
                run: away(async (it) => {
                  const problem = await it.leave(chat.id);
                  if (problem?.includes("deplete group admins"))
                    return "You're this chat's only admin, so you can't leave it yet.";
                  if (problem?.includes("admin_policy"))
                    return "Admins can't leave a chat. Ask another admin to remove you as admin first.";
                  return problem;
                }),
              }),
          },
    ].filter(Boolean);
    return h(
      React.Fragment,
      null,
      h(Menu, { items, "aria-label": `${title} options`, align: "end", tooltip: "Chat options" }),
      dialog?.kind === "rename" && h(Rename, { chat, title, onClose: () => setDialog(null) }),
      dialog?.kind === "confirm" && h(Confirm, { ask: dialog, onClose: () => setDialog(null) }),
    );
  }
  return { MembersButton, ChatMenu, Confirm, UsersIcon };
}
