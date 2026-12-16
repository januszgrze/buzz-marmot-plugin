// Which of the viewer's local agents are at work in an encrypted chat. Buzz
// tracks an agent's turn in the Buzz conversation it runs in, never in a
// Marmot chat, so a turn counts for a chat when a wake for that chat began
// it, or when the agent read the chat during it, until it answers there.

const WAKE = /^New message in your encrypted \(Marmot\) chat, chat_id ([0-9a-f]+)\./;

/** The wake text for a new message in `chat`; `wokenFor` reads it back. */
export const newMessageWake = (chat) =>
  `New message in your encrypted (Marmot) chat, chat_id ${chat}. Read it with marmot_chat_read and, if it calls for an answer, answer in that chat with marmot_chat_send. Keep its text out of this conversation.`;
export const wokenFor = (text) => (typeof text === "string" ? WAKE.exec(text)?.[1] : undefined);

const unsettled = (row) => row?.state === "waiting" || row?.state === "working";

/** Agents at work in `chat`, given Buzz's local work rows and, per
 * `agent:chat`, when the agent last read the chat (`at`, from Buzz
 * conversation `channel`) and last answered it (`sent`). */
export function workingIn(chat, rows, seen) {
  const agents = [];
  for (const row of rows ?? []) {
    if (!unsettled(row) || agents.includes(row.agent)) continue;
    const mark = seen.get(`${row.agent}:${chat}`);
    const woken = wokenFor(row.requestText) === chat ? row.startedAt : -Infinity;
    // A read counts for the turn it happened in, not for later ones there.
    const read = mark?.channel === row.channelId && mark.at >= row.startedAt ? mark.at : -Infinity;
    const since = Math.max(woken, read);
    if (since > -Infinity && !(mark?.sent >= since)) agents.push(row.agent);
  }
  return agents;
}

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAgentActivity(env) {
  const { React } = env;
  const seen = new Map();
  const listeners = new Set();
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const mark = (agent, chat, patch) => {
    const key = `${agent}:${chat}`;
    seen.set(key, { ...seen.get(key), ...patch });
    for (const listener of listeners) listener();
  };

  const agentActivity = {
    /** The agent read `chat` from Buzz conversation `channel`. */
    read: (agent, chat, channel) => typeof channel === "string" && mark(agent, chat, { channel, at: Date.now() }),
    /** The agent answered `chat`. */
    sent: (agent, chat) => mark(agent, chat, { sent: Date.now() }),
  };

  /** Buzz pubkeys of the viewer's agents at work in `chat`, as Buzz's own
   * activity for `relay` shows their turns; none on hosts without it. */
  function useWorkingAgents(relay, chat) {
    const activity = relay?.agentActivity;
    const watch = React.useCallback(
      (listener) => {
        const stops = [subscribe(listener), activity?.subscribe?.(listener)];
        return () => stops.forEach((stop) => stop?.());
      },
      [activity],
    );
    const key = React.useSyncExternalStore(watch, () => {
      if (typeof activity?.snapshot !== "function") return "";
      return workingIn(chat, activity.snapshot()?.local, seen).join(":");
    });
    return React.useMemo(() => (key ? key.split(":") : []), [key]);
  }

  return { agentActivity, useWorkingAgents };
}
