// Publishing this identity's binding and looking up others' (kind 30315).
import { newestAgentLists, newestBindings } from "./events.js";
import { AGENTS_D, BINDING_D, BINDING_KIND, DIRECTORY_LIMIT } from "../shared/constants.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createBinding(env) {
  const { ctx, store, relaySession, viewer, accountsOf, agentsAllowed } = env;
  let boundFor = null;
  let listedFor = null;
  const resetBinding = () => {
    boundFor = null;
    listedFor = null;
  };

  /** The owner of `agent` as Buzz knows it in this community. */
  const agentOwner = (agent) => {
    try {
      return ctx.reflect.get("agents")?.find?.(agent)?.owner;
    } catch {
      return undefined;
    }
  };

  /** Every binding in `events`, Buzz pubkey -> `{ account, npub }`: each
   * identity's own, then agents from their owner's list. A list is only its
   * signer's claim, so it counts for agents Buzz says that signer owns, and
   * for this identity's own. An agent's own binding wins over a list. */
  function bindingsIn(events) {
    const found = newestBindings(events);
    for (const [owner, list] of newestAgentLists(events))
      for (const [agent, account] of list.agents)
        if (!found.has(agent) && (owner === viewer() ? agent !== owner : agentOwner(agent) === owner))
          found.set(agent, { ...account, at: list.at });
    return found;
  }

  /** The Marmot account `buzz`'s published binding names, if any. */
  async function boundAccount(buzz) {
    const relay = relaySession();
    if (!buzz || typeof relay?.readRemote !== "function") return null;
    try {
      const events = await relay.readRemote([{ kinds: [BINDING_KIND], authors: [buzz], "#d": [BINDING_D], limit: 5 }]);
      return newestBindings(events).get(buzz)?.account ?? null;
    } catch {
      return null;
    }
  }

  /** Publishes this identity's list of its agents' Marmot accounts unless
   * the relay already has it, so others can invite an agent by its Buzz name
   * before the agent has run. With agents not allowed, it takes this
   * device's agents off a list published earlier. */
  async function ensureAgentBindings() {
    const relay = relaySession();
    const buzz = viewer();
    if (!relay || !buzz || !store.get().account) return;
    const mine = accountsOf(buzz).agents ?? {};
    const local = agentsAllowed(buzz)
      ? Object.entries(mine).map(([agent, found]) => [agent, { account: found.id, npub: found.npub }])
      : [];
    const key = `${buzz}:${relay.scope ?? ""}:${JSON.stringify([Object.keys(mine), local])}`;
    if (listedFor === key) return;
    if (typeof relay.readRemote !== "function" || !relay.outbox?.supports?.(BINDING_KIND)) return;
    listedFor = key;
    try {
      const current = newestAgentLists(
        await relay.readRemote([{ kinds: [BINDING_KIND], authors: [buzz], "#d": [AGENTS_D], limit: 5 }]),
      ).get(buzz);
      // Another of this identity's devices listed the agents that run there; keep them,
      // also while Buzz doesn't know the agent here.
      const kept = [...(current?.agents ?? [])].filter(
        ([agent]) => !mine[agent] && (agentOwner(agent) ?? buzz) === buzz,
      );
      const agents = Object.fromEntries([...kept, ...local].sort(([a], [b]) => (a < b ? -1 : 1)));
      const content = JSON.stringify({ v: 1, agents });
      const same =
        current &&
        current.agents.size === Object.keys(agents).length &&
        [...current.agents].every(([agent, found]) => agents[agent]?.account === found.account);
      // Nothing published and nothing to list: leave the relay alone.
      if (!same && (current || Object.keys(agents).length))
        relay.outbox.send({
          kind: BINDING_KIND,
          content,
          tags: [
            ["d", AGENTS_D],
            ["alt", "Marmot encrypted chats keys for this Buzz identity's agents"],
          ],
        });
    } catch {
      listedFor = null;
    }
  }
  /** Publishes this identity's binding unless the relay already has it. */
  async function ensureBinding() {
    const relay = relaySession();
    const account = store.get().account;
    const buzz = viewer();
    if (!relay || !account || !buzz) return;
    const key = `${buzz}:${account.id}:${relay.scope ?? ""}`;
    if (boundFor === key) return;
    boundFor = key;
    if (
      typeof relay.readRemote !== "function" ||
      !relay.outbox?.supports?.(BINDING_KIND)
    ) {
      store.set({ binding: "unsupported", bindingError: null });
      return;
    }
    try {
      const current = newestBindings(
        await relay.readRemote([
          { kinds: [BINDING_KIND], authors: [buzz], "#d": [BINDING_D], limit: 5 },
        ]),
      ).get(buzz);
      if (current?.account !== account.id)
        relay.outbox.send({
          kind: BINDING_KIND,
          content: JSON.stringify({
            v: 1,
            account: account.id,
            npub: account.npub,
          }),
          tags: [
            ["d", BINDING_D],
            ["alt", "Marmot encrypted chats key for this Buzz identity"],
          ],
        });
      store.set({ binding: "published", bindingError: null });
    } catch (error) {
      boundFor = null;
      store.set({
        binding: "failed",
        bindingError: String(error?.message ?? error),
      });
    }
  }

  /** Every published binding in this community: Marmot key -> Buzz person.
   * A Marmot key claimed by two people names neither. */
  async function loadDirectory() {
    const relay = relaySession();
    if (typeof relay?.readRemote !== "function") return;
    try {
      const events = await relay.readRemote([
        { kinds: [BINDING_KIND], "#d": [BINDING_D, AGENTS_D], limit: DIRECTORY_LIMIT },
      ]);
      const directory = {};
      const claimed = new Set();
      for (const [buzz, found] of bindingsIn(events)) {
        if (claimed.has(found.account)) delete directory[found.account];
        else directory[found.account] = buzz;
        claimed.add(found.account);
      }
      // This identity's own agents' accounts are in its home, whatever a relay lists.
      for (const [agent, found] of Object.entries(accountsOf(viewer()).agents ?? {}))
        directory[found.id] = agent;
      // Every account a list calls an agent's, also where Buzz can't confirm the
      // owner: it only decides whose messages wake no agent (src/agents/wakes.js).
      const agentAccounts = [...newestAgentLists(events).values()].flatMap((list) => [...list.agents.values()].map((found) => found.account));
      store.set({ directory, agentAccounts });
    } catch {}
  }

  /** Marmot npubs for picked Buzz people; names everyone without one. */
  async function lookupBindings(pubkeys) {
    const relay = relaySession();
    if (typeof relay?.readRemote !== "function")
      return { error: "Buzz is not connected yet." };
    // An agent's account may be in its owner's list instead of its own binding.
    const owners = pubkeys.flatMap((pubkey) => agentOwner(pubkey) ?? []);
    const found = bindingsIn(
      await relay.readRemote([
        { kinds: [BINDING_KIND], authors: pubkeys, "#d": [BINDING_D], limit: pubkeys.length * 4 },
        ...(owners.length
          ? [{ kinds: [BINDING_KIND], authors: [...new Set(owners)], "#d": [AGENTS_D], limit: owners.length * 4 }]
          : []),
      ]),
    );
    // This identity's own agents are known here before any relay has them.
    for (const [agent, account] of Object.entries(accountsOf(viewer()).agents ?? {}))
      if (!found.has(agent)) found.set(agent, { account: account.id, npub: account.npub });
    const missing = pubkeys.filter((pubkey) => !found.has(pubkey));
    return {
      npubs: pubkeys.flatMap((pubkey) => found.get(pubkey)?.npub ?? []),
      accounts: pubkeys.flatMap((pubkey) => found.get(pubkey)?.account ?? []),
      missing,
    };
  }
  return { resetBinding, ensureBinding, ensureAgentBindings, boundAccount, loadDirectory, lookupBindings };
}
