// One identity's wn session: daemon lifecycle, account, feeds, polling and chat actions.
import { errorText, failure, sleep } from "./envelope.js";
import { chatRow, hiddenSince, messageRow, otherMembers, reconcileHidden, toggled } from "./rows.js";
import { createRunner } from "./runner.js";
import { heldCount, readHeld, saveHeld, withHeld } from "./unread.js";
import { CHAT_KIND, COMMUNITY_TAG, CREATE_ATTEMPTS, HEX, HEX_KEY, HISTORY_LIMIT, MARMOT_RELAYS, POLL_MS, RELAY_SETTLE_MS, STREAM_RESTART_MS } from "../shared/constants.js";
import { shortKey } from "../shared/format.js";

export const INITIAL = Object.freeze({
  phase: "waiting", // waiting | starting | ready | failed
  step: "Waiting for your Buzz identity…",
  error: null,
  home: null,
  account: null,
  relayListsComplete: true,
  chats: [],
  invites: [],
  // Chats hidden with Hide conversation (wn-archived), until opened again or
  // someone else writes in them.
  hidden: [],
  selected: null,
  messages: {},
  // Chats marked unread on this device: group id -> { from, count }.
  held: {},
  members: {},
  notice: null,
  binding: "pending", // pending | published | unsupported | failed
  bindingError: null,
  // Marmot account hex -> Buzz pubkey, from published bindings.
  directory: {},
});

/** A daemon without its secret store still starts, and then fails every
 * account command with an unrelated error; report the real cause. */
function secretStoreError(daemon) {
  const errors = daemon?.last_runtime_activity?.errors ?? [];
  const found = errors.find((text) => /secret store is unavailable/i.test(text));
  if (!found) return null;
  return failure(
    "secret_store_unavailable",
    /secret service/i.test(found)
      ? "Your Marmot key is kept in the system keyring, which isn't available. Start or unlock a Secret Service keyring (GNOME Keyring or KWallet), then restart Buzz"
      : `Your Marmot key is kept in the system keychain, which isn't available: ${found}`,
  );
}

/** Owns one identity's daemon, account, feeds and polling. */
export function createSession(host, home, store, hooks) {
  const wn = createRunner(host, home);
  const set = store.set;
  let stopped = false;
  let chatFeed = null;
  let messageFeed = null;
  let messageFeedGroup = null;
  let poll = null;
  let refreshTimer = null;
  const membersLoading = new Set();
  const account = () => store.get().account;
  const as = (...args) => ["--account", account().id, ...args];
  const heldKey = `marmot.chats:unread:${home}`;

  function fail(error, step) {
    if (stopped) return;
    set({ phase: "failed", error, step: step ?? store.get().step });
  }

  // An agent's account names its Buzz agent in its profile, so the home says
  // whose each account is even when the plugin's own record is lost.
  const AGENT_MARK = /^buzz-agent:([0-9a-f]{64})$/;
  const agentOf = (row) => AGENT_MARK.exec(row.profile?.about ?? "")?.[1];

  async function localAccounts() {
    const listed = await wn.run(["accounts", "list"]);
    if (!listed.ok) return listed;
    return { ok: true, result: listed.result.accounts.filter((a) => a.local_signing) };
  }

  /** This identity's own account. Its agents' accounts share the home, so
   * with more than one the plugin's record, then the published binding, says
   * which; null when there is none yet. */
  async function findAccount() {
    const listed = await localAccounts();
    if (!listed.ok) return listed;
    const local = listed.result;
    const saved = hooks.owner?.();
    const agents = new Set(hooks.agentAccounts?.() ?? []);
    const mine = local.filter((a) => !agents.has(a.account_id) && !agentOf(a));
    let found = local.find((a) => a.account_id === saved) ?? (mine.length === 1 ? mine[0] : null);
    if (!found && mine.length) {
      const bound = await hooks.bound?.();
      found = mine.find((a) => a.account_id === bound) ?? null;
      if (!found)
        return failure(
          "account_unknown",
          "This Buzz identity's wn home holds more than one Marmot account and none is recorded as yours",
        );
    }
    return { ok: true, result: found ?? null };
  }

  /** Creates one more local account, leaving the others alone. */
  async function createAccount() {
    const before = await localAccounts();
    if (!before.ok) return before;
    const kept = new Set(before.result.map((a) => a.account_id));
    let last = null;
    for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt++) {
      const created = await wn.run(["create-identity"]);
      if (created.ok && created.result.relay_lists?.complete) return created;
      last = created;
      // A half-made new account cannot be repaired by the CLI; remove it.
      const after = await localAccounts();
      for (const leftover of after.ok ? after.result : [])
        if (!kept.has(leftover.account_id)) await wn.run(["logout", leftover.account_id]);
      await sleep(RELAY_SETTLE_MS);
    }
    return last.ok
      ? failure(
          "relay_lists_incomplete",
          "Could not publish the new account's relay lists",
        )
      : last;
  }

  async function start() {
    set({
      ...INITIAL,
      phase: "starting",
      home,
      held: readHeld(heldKey),
      step: "Checking the Marmot daemon…",
    });
    const status = await wn.run(["daemon", "status"]);
    if (stopped) return;
    if (!status.ok) return fail(status.error);
    let justStarted = false;
    let started = null;
    if (!status.result.running) {
      set({ step: "Starting the Marmot daemon…" });
      started = await wn.run([
        "daemon",
        "start",
        "--discovery-relays",
        MARMOT_RELAYS.join(","),
        "--default-account-relays",
        MARMOT_RELAYS.join(","),
      ]);
      if (stopped) return;
      if (!started.ok) return fail(started.error);
      justStarted = true;
    }
    const locked = secretStoreError((started ?? status).result);
    if (locked) {
      // The daemon outlives Buzz; stop it so the next start tries the keyring again.
      await wn.run(["daemon", "stop"]);
      return fail(locked.error);
    }
    set({ step: "Loading your Marmot account…" });
    const found = await findAccount();
    if (stopped) return;
    if (!found.ok) return fail(found.error);
    let summary = found.result;
    if (!summary) {
      set({ step: "Creating your Marmot account…" });
      if (justStarted) await sleep(RELAY_SETTLE_MS);
      const created = await createAccount();
      if (stopped) return;
      if (!created.ok) return fail(created.error);
      summary = created.result;
    }
    const accountStatus = await wn.run([
      "accounts",
      "status",
      summary.account_id,
    ]);
    if (stopped) return;
    hooks.account?.(summary.account_id);
    set({
      phase: "ready",
      step: "",
      account: { id: summary.account_id, npub: summary.npub },
      relayListsComplete: accountStatus.ok
        ? accountStatus.result.relay_lists?.complete !== false
        : true,
    });
    hooks.ready();
    await refresh();
    startChatFeed();
    // The daemon's own subscriptions can be slow to pick up a welcome for a
    // brand-new account; an explicit sync is cheap and catches it up.
    poll = setInterval(async () => {
      await wn.run(as("sync"));
      await refresh();
      hooks.poll();
    }, POLL_MS);
    const selected = store.get().selected;
    if (selected) void openChat(selected);
  }

  async function refresh() {
    if (stopped || !account()) return;
    const [chats, invites, archived] = await Promise.all([
      wn.run(as("chats", "list")),
      wn.run(as("groups", "invites")),
      wn.run(as("chats", "list-archived")),
    ]);
    if (stopped) return;
    const patch = {};
    if (chats.ok)
      patch.chats = withHeld(
        chats.result.chats.map(chatRow).sort((a, b) => b.at - a.at),
        store.get().held,
      );
    if (invites.ok) patch.invites = invites.result.invites.map(chatRow);
    if (archived.ok) {
      const seen = hooks.hidden?.get() ?? {};
      const { rows, since, back } = reconcileHidden(archived.result.chats, seen, account().id);
      if (JSON.stringify(since) !== JSON.stringify(seen)) hooks.hidden?.set(since);
      patch.hidden = rows;
      for (const id of back) void unhide(id);
    }
    const error = (!chats.ok && chats.error) || (!invites.ok && invites.error);
    patch.notice = error ? errorText(error) : null;
    set(patch);
    // Names and avatars come from each chat's other members.
    const known = store.get().members;
    for (const chat of [...(patch.chats ?? []), ...(patch.invites ?? []), ...(patch.hidden ?? [])])
      if (!known[chat.id]) void loadMembers(chat.id);
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void refresh(), 400);
  }

  async function startChatFeed() {
    if (stopped) return;
    try {
      chatFeed = await wn.stream(
        as("chats", "subscribe"),
        (record) => {
          if (record.result?.type === "chat") scheduleRefresh();
        },
        () => {
          chatFeed = null;
          if (!stopped) setTimeout(startChatFeed, STREAM_RESTART_MS);
        },
      );
      if (stopped) chatFeed.kill();
    } catch {
      if (!stopped) setTimeout(startChatFeed, STREAM_RESTART_MS);
    }
  }

  /** The chat's timeline, where wn has already folded reactions, replies and
   * deletions into the messages; a wn without it lists the raw messages. */
  async function loadMessages(groupId) {
    let listed = await wn.run(as("messages", "timeline", "list", groupId, "--limit", HISTORY_LIMIT));
    if (!listed.ok && !stopped) listed = await wn.run(as("messages", "list", groupId, "--limit", HISTORY_LIMIT));
    if (stopped) return;
    if (!listed.ok) return set({ notice: errorText(listed.error) });
    const rows = listed.result.messages
      .filter((m) => m.kind === CHAT_KIND && !m.deleted)
      .map(messageRow);
    set((s) => ({ messages: { ...s.messages, [groupId]: rows } }));
  }

  const reloads = new Map();
  function reloadSoon(groupId) {
    clearTimeout(reloads.get(groupId));
    reloads.set(groupId, setTimeout(() => {
      reloads.delete(groupId);
      void loadMessages(groupId);
    }, 250));
  }

  async function loadMembers(groupId) {
    if (membersLoading.has(groupId)) return;
    membersLoading.add(groupId);
    const listed = await wn
      .run(as("groups", "members", groupId))
      .finally(() => membersLoading.delete(groupId));
    if (stopped || !listed.ok) return;
    const others = otherMembers(listed.result.members, account()?.id);
    set((s) => ({ members: { ...s.members, [groupId]: others } }));
  }

  function appendMessage(groupId, message) {
    set((s) => {
      const current = s.messages[groupId] ?? [];
      if (current.some((m) => m.id === message.message_id)) return {};
      return {
        messages: {
          ...s.messages,
          [groupId]: [...current, messageRow(message)],
        },
      };
    });
  }

  async function startMessageFeed(groupId) {
    messageFeed?.kill();
    messageFeed = null;
    messageFeedGroup = groupId;
    try {
      const child = await wn.stream(
        as("messages", "subscribe", groupId, "--limit", "0"),
        (record) => {
          const result = record.result;
          if (
            result?.type === "message" &&
            result.message?.kind === CHAT_KIND
          ) {
            appendMessage(groupId, result.message);
            hooks.author(result.message.from);
            if (viewing(groupId)) void markRead(groupId);
          } else if (result?.type === "message" || result?.type === "message_delete") {
            // Reactions (kind 7), their removal and deletions (kind 5), edits.
            reloadSoon(groupId);
          }
        },
        () => {
          if (messageFeed === child) messageFeed = null;
          if (
            !stopped &&
            messageFeedGroup === groupId &&
            store.get().selected === groupId
          )
            setTimeout(() => {
              if (!messageFeed && store.get().selected === groupId)
                void startMessageFeed(groupId);
            }, STREAM_RESTART_MS);
        },
      );
      if (stopped || messageFeedGroup !== groupId) child.kill();
      else messageFeed = child;
    } catch (error) {
      set({ notice: `Live updates are off: ${error?.message ?? error}` });
    }
  }

  async function openChat(groupId) {
    if (!HEX.test(groupId ?? "")) return;
    set({ selected: groupId });
    if (!account() || stopped) return;
    if (messageFeedGroup !== groupId || !messageFeed)
      void startMessageFeed(groupId);
    await Promise.all([loadMessages(groupId), loadMembers(groupId)]);
    // Opening a chat marked unread reads it, as a Buzz channel does.
    if (viewing(groupId)) await markRead(groupId, true);
    scheduleRefresh();
  }

  /** On screen: the open chat while the window is visible. */
  function viewing(groupId) {
    return store.get().selected === groupId && globalThis.document?.visibilityState !== "hidden";
  }

  /** wn keeps the read marker per group, so unread survives reloads. A chat
   * marked unread stays unread while on screen unless `force`d. */
  async function markRead(groupId, force) {
    if (!account() || stopped) return;
    if (store.get().held[groupId]) {
      if (!force) return;
      hold(groupId, null);
    }
    hooks.read?.(groupId);
    set((s) => ({
      chats: s.chats.map((chat) => (chat.id === groupId && chat.unread ? { ...chat, unread: 0 } : chat)),
    }));
    await wn.run(as("chats", "mark-read", groupId));
  }

  function hold(groupId, mark) {
    const { [groupId]: _, ...held } = store.get().held;
    if (mark) held[groupId] = mark;
    saveHeld(heldKey, held);
    set({ held });
  }

  /** Marks the chat unread from message `from`, on this device only. */
  function markUnread(groupId, from) {
    const count = heldCount(store.get().messages[groupId] ?? [], from);
    if (!count || stopped) return;
    hold(groupId, { from, count });
    set((s) => ({ chats: s.chats.map((chat) => (chat.id === groupId ? { ...chat, unread: count } : chat)) }));
    scheduleRefresh();
  }

  function closeChat() {
    set({ selected: null });
  }

  /** Sends `text`, as a reply to message `replyTo` when given. */
  async function send(groupId, text, replyTo) {
    const reply = replyTo ? ["--reply-to", replyTo] : [];
    const sent = await wn.run(as("messages", "send", "--group", groupId, ...reply, text));
    if (!sent.ok) return errorText(sent.error);
    // Own sends never arrive on the subscription; read them back.
    await loadMessages(groupId);
    scheduleRefresh();
    return null;
  }

  let reacting = Promise.resolve();
  /** Adds or removes this account's `emoji` on a message, shown at once. wn's
   * unreact drops all of one's reactions to a message, so the others are sent
   * again after it. Toggles run one at a time. */
  function toggleReaction(groupId, messageId, emoji) {
    const me = account()?.id;
    const message = store.get().messages[groupId]?.find((m) => m.id === messageId);
    if (!me || !message || stopped) return Promise.resolve("Marmot is not ready yet.");
    const mine = message.reactions.filter((r) => r.senders.includes(me)).map((r) => r.emoji);
    const adding = !mine.includes(emoji);
    set((s) => ({
      messages: {
        ...s.messages,
        [groupId]: s.messages[groupId].map((m) =>
          m.id === messageId ? { ...m, reactions: toggled(m.reactions, emoji, me, adding) } : m,
        ),
      },
    }));
    const steps = adding ? [["react", emoji]] : [["unreact"], ...mine.filter((e) => e !== emoji).map((e) => ["react", e])];
    const work = reacting.then(async () => {
      for (const [verb, ...rest] of steps) {
        const done = await wn.run(as("messages", verb, groupId, messageId, ...rest));
        if (!done.ok) return errorText(done.error);
      }
      return null;
    });
    reacting = work.then(async () => {
      if (!stopped) await loadMessages(groupId);
    });
    return work;
  }

  /** Whether `key` (hex) is a Marmot account with a fetchable KeyPackage on
   * its relays: `{ npub }` when it is, `{ missing }` when not, `{ error }`. */
  async function checkKey(key) {
    if (!account() || stopped) return { error: "Marmot is not ready yet." };
    const checked = await wn.run(as("keys", "check", key));
    if (checked.ok && checked.result?.available && checked.result.npub)
      return { npub: checked.result.npub };
    const code = checked.error?.code ?? "";
    if (checked.ok || /missing|not_found|relay_list/.test(code)) return { missing: true };
    return { error: errorText(checked.error) };
  }

  async function accept(groupId) {
    const accepted = await wn.run(as("groups", "accept", groupId));
    if (!accepted.ok) return errorText(accepted.error);
    await refresh();
    void openChat(groupId);
    return null;
  }

  async function decline(groupId) {
    const declined = await wn.run(as("groups", "decline", groupId));
    if (!declined.ok) return errorText(declined.error);
    if (store.get().selected === groupId) set({ selected: null });
    await refresh();
    return null;
  }

  /** Runs a chat-management command, then reads the chat list again. */
  async function manage(args, after) {
    if (!account() || stopped) return "Marmot is not ready yet.";
    const done = await wn.run(as(...args));
    if (!done.ok) return errorText(done.error);
    after?.();
    await refresh();
    return null;
  }
  const rename = (groupId, name) => manage(["groups", "rename", groupId, name]);
  const mute = (groupId, duration) => manage(["chats", "mute", groupId, duration]);
  const unmute = (groupId) => manage(["chats", "unmute", groupId]);
  const leaveOrArchive = (args, groupId) =>
    manage(args, () => {
      if (store.get().selected === groupId) set({ selected: null });
    });
  const archive = (groupId) => {
    const row = store.get().chats.find((chat) => chat.id === groupId);
    if (row && hooks.hidden) hooks.hidden.set({ ...hooks.hidden.get(), [groupId]: hiddenSince(row) });
    return leaveOrArchive(["chats", "archive", groupId], groupId);
  };
  // Opening a hidden chat brings it back, as an open unhides a Buzz DM, and
  // so does a newer message from someone else (refresh).
  const unhiding = new Map();
  const unhide = (groupId) => {
    if (!unhiding.has(groupId))
      unhiding.set(groupId, manage(["chats", "unarchive", groupId]).finally(() => unhiding.delete(groupId)));
    return unhiding.get(groupId);
  };
  // A leave can stay unsettled until an admin commits it, so the chat is
  // archived too, as `groups decline` does, to drop it from the list now.
  const leave = (groupId) =>
    leaveOrArchive(["groups", "leave", groupId], groupId).then(async (problem) => {
      if (problem) return problem;
      await wn.run(as("chats", "archive", groupId));
      await refresh();
      return null;
    });

  /** Creates a group with `members` (npubs), tagged with `community`, and
   * reports who was not invited. */
  async function createChat(name, members, community) {
    const created = await wn.run(
      as(
        "groups",
        "create",
        `--description=${COMMUNITY_TAG} ${community}`,
        name,
        ...members,
      ),
    );
    if (!created.ok) return { error: errorText(created.error) };
    const groupId = created.result.group_id;
    const skipped = (created.result.member_outcomes ?? []).filter(
      (outcome) => outcome.status !== "selected",
    );
    const warning = skipped.length
      ? `Not invited: ${skipped.map((o) => `${shortKey(o.account_id_hex)} (${o.status})`).join(", ")}`
      : null;
    if (!groupId) return { error: warning ?? "No chat was created" };
    await refresh();
    return { groupId, warning };
  }

  /** A new Marmot account for one of this identity's agents, in this home
   * and daemon, with its own key in the same keychain. */
  async function createAgentAccount(agent, name) {
    if (!account() || stopped) return { error: "Marmot is not ready yet." };
    const created = await createAccount();
    if (!created.ok) return { error: errorText(created.error) };
    const id = created.result.account_id;
    const label = name || "Agent";
    // wn merges into the account's published profile, which a slow relay may
    // not serve yet: wait for it instead of making another account.
    let marked;
    for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt++) {
      if (attempt) await sleep(RELAY_SETTLE_MS);
      marked = await wn.run(
        ["--account", id, "profile", "update", "--name", label, "--display-name", label, "--about", `buzz-agent:${agent}`],
      );
      if (marked.ok || marked.error?.code !== "profile_update_inconclusive") break;
    }
    if (!marked.ok) {
      await wn.run(["logout", id]);
      return { error: errorText(marked.error) };
    }
    return { id, npub: created.result.npub };
  }

  /** The local account already made for Buzz agent `agent`: `{ id, npub }`,
   * null when there is none, undefined when the home can't be read. */
  async function agentAccount(agent) {
    const listed = await localAccounts();
    if (!listed.ok) return undefined;
    const found = listed.result.find((a) => agentOf(a) === agent);
    return found ? { id: found.account_id, npub: found.npub } : null;
  }

  /** Whether `id` is still a local account here; null when that can't be read. */
  async function hasAccount(id) {
    const listed = await localAccounts();
    return listed.ok ? listed.result.some((a) => a.account_id === id) : null;
  }

  /** Chat actions as an agent's account `id`; nothing here touches the
   * owner's chats or the plugin's store. */
  function agent(id) {
    const me = (...args) => ["--account", id, ...args];
    const result = async (args, pick) => {
      if (stopped) return { error: "Marmot is not ready yet." };
      const done = await wn.run(me(...args));
      return done.ok ? pick(done.result) : { error: errorText(done.error) };
    };
    return {
      async chats() {
        await wn.run(me("sync"));
        const [chats, invites] = await Promise.all([
          result(["chats", "list"], (r) => ({ rows: r.chats.map(chatRow) })),
          result(["groups", "invites"], (r) => ({ rows: r.invites.map(chatRow) })),
        ]);
        if (chats.error || invites.error) return { error: chats.error ?? invites.error };
        const invited = new Set(invites.rows.map((invite) => invite.id));
        return { chats: chats.rows.filter((chat) => !invited.has(chat.id)), invites: invites.rows };
      },
      members: (groupId) =>
        result(["groups", "members", groupId], (r) => ({ members: otherMembers(r.members, id) })),
      accept: (groupId) => result(["groups", "accept", groupId], () => ({})),
      read: (groupId, limit) =>
        // wn's limit counts reactions and other kinds too, so take a full page.
        result(["messages", "list", groupId, "--limit", HISTORY_LIMIT], (r) => ({
          messages: r.messages
            .filter((m) => m.kind === CHAT_KIND)
            .slice(-limit)
            .map(messageRow),
        })),
      send: (groupId, text, replyTo) =>
        result(["messages", "send", "--group", groupId, ...(replyTo ? ["--reply-to", replyTo] : []), text], () => ({})),
    };
  }

  function stop() {
    stopped = true;
    clearInterval(poll);
    clearTimeout(refreshTimer);
    for (const timer of reloads.values()) clearTimeout(timer);
    chatFeed?.kill();
    messageFeed?.kill();
  }

  void start().catch((error) =>
    fail({ code: "unexpected", message: String(error?.message ?? error) }),
  );
  return {
    stop,
    refresh,
    openChat,
    closeChat,
    markRead,
    markUnread,
    viewing,
    send,
    toggleReaction,
    createAgentAccount,
    agentAccount,
    hasAccount,
    agent,
    accept,
    decline,
    createChat,
    checkKey,
    rename,
    mute,
    unmute,
    archive,
    unhide,
    leave,
  };
}
