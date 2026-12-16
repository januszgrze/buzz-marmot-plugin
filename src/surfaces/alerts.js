// OS notifications for new encrypted messages and invites, and the Dock count.
import { INITIAL } from "../marmot/session.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAlerts(env) {
  const { ctx, store, isMuted, pageTarget, entries, allEntries, subscribeEntries, unreadCount } = env;
  const notifications = ctx.reflect.get("notifications");
  if (!notifications) return {};

  if (typeof notifications.dockBadge === "function") {
    try {
      notifications.dockBadge({
        id: "unread",
        count: (allows) => unreadCount(entries(), (item) => allows(pageTarget({ chat: item.id }))),
        subscribe: subscribeEntries,
      });
    } catch {}
  }

  let category = null;
  try {
    category = notifications.register({ id: "messages", label: "Encrypted messages" });
  } catch {}
  if (!category) return {};

  // What each chat had when last looked at; null until the first ready list,
  // so starting up alerts nothing.
  let seen = null;
  const alert = (item, sourceKey, body) =>
    void category
      .submit({
        sourceKey,
        target: pageTarget({ chat: item.id }),
        // Another community's chat names it: opening it takes a switch.
        title: item.elsewhere ? `${item.title} · ${item.elsewhere.replace(/^wss?:\/\//, "")}` : item.title,
        // Message text stays out of the OS notification centre.
        body,
        eligible: () => {
          if (isMuted(item.id)) return false;
          const onScreen = env.session?.viewing(item.id) && globalThis.document?.hasFocus?.() !== false;
          return !onScreen || notifications.notifyWhileViewing?.() === true;
        },
      })
      .catch(() => {});
  const check = () => {
    const state = store.get();
    if (state.phase !== "ready") {
      seen = null;
      return;
    }
    // Ready comes before the first chat list; that list is the baseline.
    if (state.chats === INITIAL.chats && state.invites === INITIAL.invites) return;
    const next = new Map([
      ...state.chats.map((chat) => [chat.id, { unread: chat.unread, at: chat.at }]),
      ...state.invites.map((invite) => [invite.id, "invite"]),
    ]);
    if (seen)
      for (const item of allEntries(state)) {
        const before = seen.get(item.id);
        if (item.muted) continue;
        if (item.invite && before !== "invite")
          alert(item, `invite:${item.id}`, "Invited you to an encrypted chat");
        // Marking a chat unread raises its count without a new message.
        else if (!item.invite && item.unread > (before?.unread ?? 0) && item.chat.at !== before?.at)
          alert(item, `${item.id}:${item.chat.at}`, "New encrypted message");
      }
    seen = next;
  };
  ctx.effect(() => store.subscribe(check));
  return {};
}
