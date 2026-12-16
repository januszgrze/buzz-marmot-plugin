// Wakes a Buzz agent when one of its encrypted chats gets a message from
// another person, or it is invited to one. Buzz wakes an agent in a Buzz
// conversation, so an agent is woken where it last used a marmot_ tool; one
// that never used them is not woken. The wake names the chat, never its text.
import { HEX_KEY, WAKE_POLL_MS } from "../shared/constants.js";

// How far back a check looks for a message it has not woken the agent for.
const RECENT = 30;
// Agents answering each other is held to this many wakes per chat an hour.
const HOURLY = 20;
const HOUR_MS = 3_600_000;

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAgentWakes(env) {
  const { ctx, store, viewer, agentsAllowed, accountsOf, setAccounts, loadDirectory } = env;
  const agents = ctx.reflect.get("agents");
  // Per `owner:agent`: each chat's activity time and the newest message the
  // agent was woken for or read itself, and the invitations it was told of.
  const watched = new Map();
  let polling = false;

  /** Remembers the Buzz conversation the agent used a marmot_ tool in. */
  function place(agent, context) {
    const owner = viewer();
    const saved = accountsOf(owner).agents?.[agent];
    const channel = context?.channel;
    // As Buzz's own watches: a wake answers in a thread, or at the top of a Solo chat.
    if (!saved || typeof channel !== "string" || !channel || !(context.root || context.topLevel)) return;
    const root = !context.topLevel && HEX_KEY.test(context.root ?? "") ? context.root : undefined;
    if (!root && !context.topLevel) return;
    if (saved.wake?.channel === channel && saved.wake?.root === root) return;
    setAccounts(owner, { agents: { ...accountsOf(owner).agents, [agent]: { ...saved, wake: { channel, ...(root && { root }) } } } });
  }

  /** The agent read `chat` up to message `id`, so that message wakes nobody. */
  function read(agent, chat, id) {
    const state = watched.get(`${viewer()}:${agent}`);
    if (state && id) state.newest.set(chat, id);
  }

  /** Whether a Marmot account is some Buzz agent's: on a published agent
   * list, or bound to what Buzz knows as an agent. Two people's agents in
   * one chat would otherwise wake each other without end. */
  function isAgent(account) {
    const state = store.get();
    if (state.agentAccounts?.includes(account)) return true;
    const buzz = state.directory?.[account];
    try {
      return Boolean(buzz && agents.find?.(buzz));
    } catch {
      return false;
    }
  }

  /** Whether Buzz took the wake; a refused one is tried again next time. */
  async function wake(owner, agent, text) {
    const at = accountsOf(owner).agents?.[agent.pubkey]?.wake;
    if (!at) return false;
    const current = () => viewer() === owner && agentsAllowed(owner);
    try {
      if (agents.supportsGuardedWake === true) {
        const done = await agents.wake(agent.key, { ...at, text }, { current });
        if (done?.status === "delivered") return true;
        // An agent type without guarded wakes takes a plain one.
        if (done?.reason !== "refused") return false;
      }
      if (!current()) return false;
      agents.wake(agent.key, { ...at, text });
      return true;
    } catch {
      return false;
    }
  }

  async function check(owner, agent, account, siblings) {
    const as = env.session?.agent(account.id);
    const listed = await as?.chats();
    if (!listed || listed.error) return;
    const key = `${owner}:${agent.pubkey}`;
    let state = watched.get(key);
    // What is there when watching starts is not news.
    const baseline = !state;
    if (!state) watched.set(key, (state = { at: new Map(), newest: new Map(), invites: new Set(), woken: new Map() }));
    for (const invite of listed.invites) {
      if (state.invites.has(invite.id)) continue;
      if (
        baseline ||
        (await wake(
          owner,
          agent,
          `You were invited to an encrypted (Marmot) chat, chat_id ${invite.id}. See marmot_chats_list; accept with marmot_chat_accept only if your owner would expect it.`,
        ))
      )
        state.invites.add(invite.id);
    }
    for (const chat of listed.chats) {
      if (state.at.get(chat.id) === chat.at) continue;
      const recent = (await as.read(chat.id, RECENT)).messages;
      const latest = recent?.at(-1);
      if (!latest) continue;
      // News is anything from someone else since the agent last read, wrote or
      // was woken, also when one of the owner's agents has answered since.
      const from = Math.max(recent.findIndex((m) => m.id === state.newest.get(chat.id)), recent.findLastIndex((m) => m.own));
      const others = baseline ? [] : recent.slice(from + 1).filter((m) => !m.own && !siblings.has(m.from));
      const woken = (state.woken.get(chat.id) ?? []).filter((at) => Date.now() - at < HOUR_MS);
      // Over the limit, the chat stays news until a wake is free again.
      if (others.length && woken.length >= HOURLY) continue;
      // Who is an agent is read again before a wake: a list may be new.
      if (others.some((m) => !isAgent(m.from))) await loadDirectory();
      const news = others.some((m) => !isAgent(m.from));
      if (
        news &&
        !(await wake(
          owner,
          agent,
          `New message in your encrypted (Marmot) chat, chat_id ${chat.id}. Read it with marmot_chat_read and, if it calls for an answer, answer in that chat with marmot_chat_send. Keep its text out of this conversation.`,
        ))
      )
        continue;
      if (news) state.woken.set(chat.id, [...woken, Date.now()]);
      state.at.set(chat.id, chat.at);
      state.newest.set(chat.id, latest.id);
    }
  }

  async function poll() {
    const owner = viewer();
    // Off, or another identity: what arrives meanwhile is not news later.
    if (!owner || !agentsAllowed(owner)) watched.clear();
    if (polling || !owner || store.get().phase !== "ready" || !agentsAllowed(owner)) return;
    polling = true;
    try {
      const saved = accountsOf(owner).agents ?? {};
      // An owner's agents answering each other would never stop.
      const siblings = new Set(Object.values(saved).map((account) => account.id));
      const seen = new Set();
      const snapshot = agents.snapshot();
      for (const key of watched.keys()) if (!key.startsWith(`${owner}:`)) watched.delete(key);
      for (const agent of [...(snapshot?.running ?? []), ...(snapshot?.agents ?? [])]) {
        const account = saved[agent?.pubkey];
        if (!account || agent.owner !== owner || agent.place !== "here" || agent.deleting || seen.has(agent.pubkey)) continue;
        seen.add(agent.pubkey);
        await check(owner, agent, account, siblings);
      }
    } catch {
    } finally {
      polling = false;
    }
  }

  if (typeof agents?.wake !== "function" || typeof agents.snapshot !== "function") return {};
  ctx.effect(() => {
    const timer = setInterval(() => void poll(), WAKE_POLL_MS);
    return () => clearInterval(timer);
  });
  return { agentWakes: { place, read } };
}
