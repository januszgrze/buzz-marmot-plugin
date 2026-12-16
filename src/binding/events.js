// Kind 30315 binding events: parsing and picking the newest per Buzz author.
import { AGENTS_D, BINDING_D, BINDING_KIND, HEX_KEY, NPUB } from "../shared/constants.js";

/** A binding event's Marmot account, or null when it is not one. */
export function parseBinding(event) {
  if (
    event?.kind !== BINDING_KIND ||
    !event.tags?.some((tag) => tag[0] === "d" && tag[1] === BINDING_D)
  )
    return null;
  try {
    const body = JSON.parse(event.content);
    if (HEX_KEY.test(body?.account) && NPUB.test(body?.npub))
      return { account: body.account, npub: body.npub };
  } catch {}
  return null;
}

/** The agents an owner's newest list event names: agent Buzz pubkey ->
 * `{ account, npub }`, per owner. The list is the owner's claim only. */
export function newestAgentLists(events) {
  const newest = new Map();
  for (const event of events ?? []) {
    if (
      event?.kind !== BINDING_KIND ||
      !HEX_KEY.test(event.pubkey ?? "") ||
      !event.tags?.some((tag) => tag[0] === "d" && tag[1] === AGENTS_D)
    )
      continue;
    const old = newest.get(event.pubkey);
    if (old && event.created_at <= old.at) continue;
    const agents = new Map();
    try {
      for (const [agent, found] of Object.entries(JSON.parse(event.content)?.agents ?? {}))
        if (HEX_KEY.test(agent) && HEX_KEY.test(found?.account) && NPUB.test(found?.npub))
          agents.set(agent, { account: found.account, npub: found.npub });
    } catch {}
    newest.set(event.pubkey, { agents, at: event.created_at });
  }
  return newest;
}

/** The newest binding per Buzz author. */
export function newestBindings(events) {
  const newest = new Map();
  for (const event of events ?? []) {
    const binding = parseBinding(event);
    if (!binding || !HEX_KEY.test(event.pubkey ?? "")) continue;
    const old = newest.get(event.pubkey);
    if (!old || event.created_at > old.at)
      newest.set(event.pubkey, { ...binding, at: event.created_at });
  }
  return newest;
}
