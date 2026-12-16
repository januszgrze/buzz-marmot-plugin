// Wakes a Buzz agent when one of its encrypted chats gets a message from
// another person, or it is invited to one. Buzz wakes an agent in a Buzz
// conversation, so an agent is woken where it last used a marmot_ tool; one
// that never used them is not woken. The wake names the chat, never its text.
import { HEX_KEY, WAKE_POLL_MS } from "../shared/constants.js";
import { iso } from "../shared/format.js";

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
  // What the checks last did, for marmot_wake_status: the last poll, and per
  // `owner:agent` why it was skipped, each chat's decision and the last wake.
  // Never a message's text.
  let lastPoll = null;
  const report = new Map();
  let polling = false;

  /** Remembers the Buzz conversation the agent used a marmot_ tool in, and
   * its membership there: in another community the channel is unknown. */
  function place(agent, context, membership) {
    const owner = viewer();
    const saved = accountsOf(owner).agents?.[agent];
    const channel = context?.channel;
    // As Buzz's own watches: a wake answers in a thread, or at the top of a Solo chat.
    if (!saved || typeof channel !== "string" || !channel || !(context.root || context.topLevel)) return;
    const root = !context.topLevel && HEX_KEY.test(context.root ?? "") ? context.root : undefined;
    if (!root && !context.topLevel) return;
    const key = typeof membership === "string" && membership.startsWith(agent) ? membership : undefined;
    if (saved.wake?.channel === channel && saved.wake?.root === root && saved.wake?.key === key) return;
    setAccounts(owner, {
      agents: { ...accountsOf(owner).agents, [agent]: { ...saved, wake: { channel, ...(root && { root }), ...(key && { key }) } } },
    });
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

  const noted = (key) => {
    if (!report.has(key)) report.set(key, { chats: {} });
    return report.get(key);
  };

  /** Whether Buzz took the wake; a refused one is tried again next time. The
   * outcome goes to the report under `about`. */
  async function wake(owner, agent, text, about) {
    const outcome = await attempt(owner, agent, text);
    noted(`${owner}:${agent.pubkey}`).wake = { at: iso(Date.now()), ...about, outcome };
    return outcome === "delivered" || outcome.endsWith("plain wake sent");
  }

  async function attempt(owner, agent, text) {
    const at = accountsOf(owner).agents?.[agent.pubkey]?.wake;
    if (!at) return "no wake target: the agent has not used a marmot_ tool in a thread or Solo chat";
    const { key = agent.key, ...where } = at;
    // A saved destination without a root came from a top-level tool context.
    // Buzz requires the flag explicitly; just a channel is not a wake target.
    // Derive it here so destinations saved before this fix also keep working.
    const target = { ...where, ...(!where.root && { topLevel: true }), text };
    const current = () => viewer() === owner && agentsAllowed(owner);
    try {
      if (agents.supportsGuardedWake === true) {
        const done = await agents.wake(key, target, { current });
        if (done?.status === "delivered") return "delivered";
        // An agent type without guarded wakes takes a plain one.
        if (done?.reason !== "refused") return `dropped: ${done?.reason ?? done?.status ?? "no answer"}`;
      }
      if (!current()) return "dropped: stale";
      await agents.wake(key, target);
      return agents.supportsGuardedWake === true ? "refused, plain wake sent" : "plain wake sent";
    } catch (error) {
      return `error: ${error?.message ?? error}`;
    }
  }

  async function check(owner, agent, account, siblings) {
    const key = `${owner}:${agent.pubkey}`;
    const seen = noted(key);
    seen.at = iso(Date.now());
    seen.skipped = undefined;
    const as = env.session?.agent(account.id);
    const listed = await as?.chats();
    if (!listed || listed.error) {
      seen.skipped = `chats: ${listed?.error ?? "Marmot is not ready yet."}`;
      return;
    }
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
          { invite_id: invite.id },
        ))
      )
        state.invites.add(invite.id);
    }
    for (const chat of listed.chats) {
      if (state.at.get(chat.id) === chat.at) continue;
      const decide = (decision) => (seen.chats[chat.id] = { activity: iso(chat.at), decided: iso(Date.now()), decision });
      const page = await as.read(chat.id, RECENT);
      const recent = page.messages;
      const latest = recent?.at(-1);
      if (!latest) {
        decide(page.error ? `read: ${page.error}` : "no messages");
        continue;
      }
      // News is anything from someone else since the agent last read, wrote or
      // was woken, also when one of the owner's agents has answered since.
      const from = Math.max(recent.findIndex((m) => m.id === state.newest.get(chat.id)), recent.findLastIndex((m) => m.own));
      const others = baseline ? [] : recent.slice(from + 1).filter((m) => !m.own && !siblings.has(m.from));
      const woken = (state.woken.get(chat.id) ?? []).filter((at) => Date.now() - at < HOUR_MS);
      // Over the limit, the chat stays news until a wake is free again.
      if (others.length && woken.length >= HOURLY) {
        decide("hourly wake limit reached");
        continue;
      }
      // Who is an agent is read again before a wake: a list may be new.
      if (others.some((m) => !isAgent(m.from))) await loadDirectory();
      const news = others.some((m) => !isAgent(m.from));
      if (
        news &&
        !(await wake(
          owner,
          agent,
          `New message in your encrypted (Marmot) chat, chat_id ${chat.id}. Read it with marmot_chat_read and, if it calls for an answer, answer in that chat with marmot_chat_send. Keep its text out of this conversation.`,
          { chat_id: chat.id },
        ))
      ) {
        decide("not woken (see last_wake), tried again next check");
        continue;
      }
      decide(
        news ? "woken"
        : baseline ? "baseline: already there when watching started"
        : others.length ? "only agents' messages"
        : "nothing new from people",
      );
      if (news) state.woken.set(chat.id, [...woken, Date.now()]);
      state.at.set(chat.id, chat.at);
      state.newest.set(chat.id, latest.id);
    }
  }

  async function poll() {
    const owner = viewer();
    // Off, or another identity: what arrives meanwhile is not news later.
    if (!owner || !agentsAllowed(owner)) watched.clear();
    const skipped =
      !owner ? "no Buzz identity"
      : !agentsAllowed(owner) ? "agents setting is off"
      : store.get().phase !== "ready" ? `encrypted chats not ready: ${store.get().phase}`
      : undefined;
    if (skipped) lastPoll = { at: iso(Date.now()), skipped };
    // A wake Buzz has not answered yet holds every later check.
    else if (polling) lastPoll.still_running = iso(Date.now());
    if (skipped || polling) return;
    polling = true;
    const run = (lastPoll = { at: iso(Date.now()) });
    try {
      const saved = accountsOf(owner).agents ?? {};
      // An owner's agents answering each other would never stop.
      const siblings = new Set(Object.values(saved).map((account) => account.id));
      const seen = new Set();
      const snapshot = agents.snapshot();
      run.agents = snapshot?.status;
      for (const key of watched.keys()) if (!key.startsWith(`${owner}:`)) watched.delete(key);
      for (const agent of [...(snapshot?.running ?? []), ...(snapshot?.agents ?? [])]) {
        if (agent?.owner !== owner || seen.has(agent.pubkey)) continue;
        const account = saved[agent.pubkey];
        const why =
          agent.place !== "here" ? `runs ${agent.place}, not on this device`
          : agent.deleting ? "being deleted"
          : !account ? "no Marmot account yet"
          : undefined;
        if (why) {
          Object.assign(noted(`${owner}:${agent.pubkey}`), { at: iso(Date.now()), skipped: why });
          continue;
        }
        seen.add(agent.pubkey);
        await check(owner, agent, account, siblings);
      }
    } catch (error) {
      run.error = String(error?.message ?? error);
    } finally {
      run.finished = iso(Date.now());
      polling = false;
    }
  }

  /** What the checks last did for `agent` of the signed-in identity. */
  function status(agent) {
    const owner = viewer();
    const seen = report.get(`${owner}:${agent}`);
    const { key: membership, ...target } = accountsOf(owner).agents?.[agent]?.wake ?? {};
    const skipped = seen ? seen.skipped : lastPoll?.finished && "not among the agents Buzz runs here for you";
    return {
      checks_every_seconds: WAKE_POLL_MS / 1000,
      guarded_wakes: agents.supportsGuardedWake === true,
      last_poll: lastPoll,
      wake_target: target.channel ? { ...target, ...(membership && { membership }) } : null,
      last_check: seen?.at ?? null,
      ...(skipped && { skipped }),
      chats: Object.entries(seen?.chats ?? {}).map(([id, chat]) => ({ chat_id: id, ...chat })),
      last_wake: seen?.wake ?? null,
    };
  }

  if (typeof agents?.wake !== "function" || typeof agents.snapshot !== "function") return {};
  ctx.effect(() => {
    const timer = setInterval(() => void poll(), WAKE_POLL_MS);
    return () => clearInterval(timer);
  });
  return { agentWakes: { place, read, status } };
}
