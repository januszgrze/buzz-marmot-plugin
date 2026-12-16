// Which of the viewer's local agents are at work in an encrypted chat. Buzz
// tracks an agent's turn in the Buzz conversation it runs in, never in a
// Marmot chat, so a turn counts for a chat when a wake for that chat began
// it, or when the agent read the chat during it, until the turn settles.

const WAKE = /^New message in your encrypted \(Marmot\) chat, chat_id ([0-9a-f]+)\./;

/** The wake text for a new message in `chat`; `wokenFor` reads it back. */
export const newMessageWake = (chat) =>
  `New message in your encrypted (Marmot) chat, chat_id ${chat}. Read it with marmot_chat_read and, if it calls for an answer, answer in that chat with marmot_chat_send. Keep its text out of this conversation.`;
export const wokenFor = (text) => (typeof text === "string" ? WAKE.exec(text)?.[1] : undefined);

const unsettled = (row) => row?.state === "waiting" || row?.state === "working";

/** Agents at work in `chat`, given Buzz's local work rows and, per
 * `agent:chat`, when the agent last read the chat (`at`) and from which
 * Buzz conversation (`channel`). */
export function workingIn(chat, rows, reads) {
  const agents = [];
  for (const row of rows ?? []) {
    if (!unsettled(row) || agents.includes(row.agent)) continue;
    const read = reads.get(`${row.agent}:${chat}`);
    // A read counts for the turn it happened in, not for later ones there.
    if (
      wokenFor(row.requestText) === chat ||
      (read?.channel === row.channelId && read.at >= row.startedAt)
    )
      agents.push(row.agent);
  }
  return agents;
}

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAgentActivity(env) {
  const { React } = env;
  const reads = new Map();
  const listeners = new Set();
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const agentActivity = {
    /** The agent read `chat` from Buzz conversation `channel`. */
    read(agent, chat, channel) {
      if (typeof channel !== "string") return;
      reads.set(`${agent}:${chat}`, { channel, at: Date.now() });
      for (const listener of listeners) listener();
    },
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
      return workingIn(chat, activity.snapshot()?.local, reads).join(":");
    });
    return React.useMemo(() => (key ? key.split(":") : []), [key]);
  }

  return { agentActivity, useWorkingAgents };
}
