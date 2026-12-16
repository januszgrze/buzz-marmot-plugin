// The chats the active community shows, with their titles: what search and
// the quick view read. Alerts and the Dock count read every community's.
import { shownUnread } from "../marmot/rows.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createEntries(env) {
  const { ctx, store, prefs, mutedChats, isMuted, relaySession, emptyProfiles, activeCommunity, inView, buzzOf, personName, chatTitle, avatarSrc } = env;

  const profilesNow = () => relaySession()?.profiles?.snapshot?.() ?? emptyProfiles;

  /** Invites first, then chats by recent activity, as the sidebar lists them,
   * then the hidden chats the sidebar leaves out. */
  function entries(state = store.get(), profiles = profilesNow(), everywhere = false) {
    if (state.phase !== "ready") return [];
    const relay = relaySession();
    const community = activeCommunity();
    const { untagged, unreadMarks } = prefs.get();
    // `everywhere` takes every community's chats; untagged ones stay opt-in.
    const visible = (chat) => inView(chat, community, untagged) || (everywhere && !!chat.community);
    const elsewhere = (chat) => (everywhere && !inView(chat, community, untagged) ? chat.community : undefined);
    const invited = new Set(state.invites.map((invite) => invite.id));
    const entry = (chat, invite) => {
      const hidden = !!chat.hidden;
      const people = (state.members[chat.id] ?? []).map((member) => buzzOf(state, member));
      const first = people[0];
      return {
        id: chat.id,
        chat,
        invite,
        // Set when the chat is another community's.
        elsewhere: elsewhere(chat),
        title: chatTitle(state, chat, profiles),
        // A group's title is its own name, so search also matches its members.
        names: people.map((pubkey) => personName(profiles, pubkey)),
        // Hidden with Hide conversation; opening it unhides it.
        hidden,
        unread: invite || hidden ? 0 : shownUnread(chat, unreadMarks),
        muted: isMuted(chat.id),
        src: first ? avatarSrc(relay, profiles.get(first)?.picture) : undefined,
      };
    };
    return [
      ...state.invites.filter(visible).map((chat) => entry(chat, true)),
      ...state.chats
        .filter((chat) => !chat.pending && !invited.has(chat.id) && visible(chat))
        .map((chat) => entry(chat, false)),
      ...(state.hidden ?? []).filter(visible).map((chat) => entry(chat, false)),
    ];
  }

  /** Every community's chats: alerts and the Dock count are not per community. */
  const allEntries = (state, profiles) => entries(state, profiles, true);

  /** Calls `listener` whenever `entries()` may answer differently. */
  function subscribeEntries(listener) {
    const stops = [store.subscribe(listener), prefs.subscribe(listener), mutedChats.subscribe(listener), ctx.relay.subscribe(listener)];
    let profiles = null;
    let stopProfiles = null;
    const follow = () => {
      const next = relaySession()?.profiles;
      if (next === profiles) return;
      stopProfiles?.();
      profiles = next;
      stopProfiles = next?.subscribe?.(listener) ?? null;
    };
    follow();
    stops.push(ctx.relay.subscribe(follow));
    return () => {
      for (const stop of stops) stop();
      stopProfiles?.();
    };
  }

  /** Unread messages plus invites, leaving muted chats out. */
  const unreadCount = (list = entries(), allows = () => true) =>
    list.reduce(
      (sum, item) => (item.muted || !allows(item) ? sum : sum + (item.invite ? 1 : item.unread)),
      0,
    );
  return { entries, allEntries, subscribeEntries, unreadCount, profilesNow };
}
