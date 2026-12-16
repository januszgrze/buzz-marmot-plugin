// A Marmot account for each Buzz agent this identity owns, made when Buzz
// first lists the agent. The accounts live in the owner's wn home and daemon,
// each with its own key in the same keychain; the plugin remembers which
// agent has which, and the owner publishes that list (src/binding).
import { HEX_KEY } from "../shared/constants.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAgentAccounts(env) {
  const { ctx, store, viewer, accountsOf, setAccounts, ensureAgentBindings } = env;
  const agents = ctx.reflect.get("agents");
  // One creation at a time: wn tells a new account from a half-made one by
  // comparing the account list before and after.
  let queue = Promise.resolve();
  const making = new Map();
  // When an agent's account last failed to be made, so provisioning waits.
  const failed = new Map();
  const RETRY_MS = 60_000;

  /** The agent's account `{ id, npub }`, creating it when it has none or its
   * account is gone from this home; `{ error }` when that fails. */
  function ensureAgentAccount(agent, name) {
    const owner = viewer();
    if (!HEX_KEY.test(agent ?? "") || !owner) return Promise.resolve({ error: "Marmot is not ready yet." });
    const key = `${owner}:${agent}`;
    const pending = making.get(key);
    if (pending) return pending;
    const made = (queue = queue.then(async () => {
      const session = env.session;
      if (!session || store.get().phase !== "ready" || viewer() !== owner) return { error: "Marmot is not ready yet." };
      const saved = accountsOf(owner).agents?.[agent];
      // Only a home that answers "not here" replaces a recorded account.
      if (saved && (await session.hasAccount(saved.id)) !== false) return saved;
      const created = await session.createAgentAccount(name);
      if (created.error) {
        failed.set(key, Date.now());
        return created;
      }
      failed.delete(key);
      setAccounts(owner, { agents: { ...accountsOf(owner).agents, [agent]: created } });
      void ensureAgentBindings();
      return created;
    })).finally(() => making.delete(key));
    making.set(key, made);
    queue = made.catch(() => {});
    return made;
  }

  /** Gives every agent of this identity that Buzz lists here an account. */
  function provision() {
    const owner = viewer();
    if (!owner || store.get().phase !== "ready" || typeof agents?.snapshot !== "function") return;
    void ensureAgentBindings();
    let snapshot;
    try {
      snapshot = agents.snapshot();
    } catch {
      return;
    }
    const saved = accountsOf(owner).agents ?? {};
    for (const agent of [...(snapshot?.agents ?? []), ...(snapshot?.running ?? [])])
      if (agent?.owner === owner && HEX_KEY.test(agent.pubkey ?? "") && !saved[agent.pubkey] && !agent.deleting && !(Date.now() - (failed.get(`${owner}:${agent.pubkey}`) ?? 0) < RETRY_MS))
        void ensureAgentAccount(agent.pubkey, agent.name).catch(() => {});
  }

  ctx.effect(() => {
    provision();
    const stops = [store.subscribe(provision)];
    if (typeof agents?.subscribe === "function") stops.push(agents.subscribe(provision));
    return () => {
      for (const stop of stops) stop();
    };
  });
  return { ensureAgentAccount };
}
