// The chats the active community shows, with their titles: what search, the
// quick view, alerts and the Dock count read.

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createEntries(env) {
  const { ctx, store, prefs, mutedChats, isMuted, relaySession, emptyProfiles, activeCommunity, inView, buzzOf, personName, chatTitle, avatarSrc } = env;

  const profilesNow = () => relaySession()?.profiles?.snapshot?.() ?? emptyProfiles;

  /** Invites first, then chats by recent activity, as the sidebar lists them. */
  function entries(state = store.get(), profiles = profilesNow()) {
    if (state.phase !== "ready") return [];
    const relay = relaySession();
    const community = activeCommunity();
    const { untagged } = prefs.get();
    const visible = (chat) => inView(chat, community, untagged);
    const invited = new Set(state.invites.map((invite) => invite.id));
    const entry = (chat, invite) => {
      const people = (state.members[chat.id] ?? []).map((member) => buzzOf(state, member));
      const first = people[0];
      return {
        id: chat.id,
        chat,
        invite,
        title: chatTitle(state, chat, profiles),
        // A group's title is its own name, so search also matches its members.
        names: people.map((pubkey) => personName(profiles, pubkey)),
        unread: invite ? 0 : chat.unread,
        muted: isMuted(chat.id),
        src: first ? avatarSrc(relay, profiles.get(first)?.picture) : undefined,
      };
    };
    return [
      ...state.invites.filter(visible).map((chat) => entry(chat, true)),
      ...state.chats
        .filter((chat) => !chat.pending && !invited.has(chat.id) && visible(chat))
        .map((chat) => entry(chat, false)),
    ];
  }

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
  return { entries, subscribeEntries, unreadCount, profilesNow };
}
