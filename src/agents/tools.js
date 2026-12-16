// Tools that let the owner's Buzz agents use encrypted chats. An agent acts
// through this identity's own Marmot account, so its messages are the
// owner's to everyone else in the chat. Off until the owner allows it.
import { HEX } from "../shared/constants.js";

const MAX_READ = 200;
const MAX_TEXT_BYTES = 32 * 1024;

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAgentTools(env) {
  const { ctx, store, prefs, viewer, buzzOf } = env;
  const agents = ctx.reflect.get("agents");
  if (typeof agents?.addTool !== "function") return {};

  /** The running session, or a tool error saying why there is none. */
  function ready(client) {
    if (!viewer() || prefs.get().agentsOwner !== viewer())
      throw new Error(
        "Encrypted chats are closed to agents. Your owner can allow it in Settings → Plugins → Encrypted chats.",
      );
    // The chats belong to the signed-in identity; only its own agents get them.
    if (client?.owner && client.owner !== viewer()) throw new Error("Encrypted chats belong to another Buzz identity.");
    const state = store.get();
    if (state.phase !== "ready" || !env.session)
      throw new Error(`Encrypted chats are not ready: ${state.error?.message ?? (state.step || "starting")}`);
    return env.session;
  }

  function chatId(args) {
    const id = args.chat_id;
    if (typeof id !== "string" || !HEX.test(id)) throw new Error("chat_id must be an id from marmot_chats_list");
    const state = store.get();
    if (!state.chats.some((chat) => chat.id === id))
      throw new Error(
        state.invites.some((invite) => invite.id === id)
          ? "That chat is an invitation your owner hasn't accepted."
          : "No encrypted chat has that id; see marmot_chats_list.",
      );
    return id;
  }

  const reply = (value) => JSON.stringify(value, null, 2);
  const iso = (at) => (at ? new Date(at > 1e12 ? at : at * 1000).toISOString() : null);
  /** A Marmot member as the Buzz pubkey bound to it, when one is. */
  const person = (state, member) => {
    const buzz = buzzOf(state, member);
    return buzz === member ? { marmot: member } : { buzz, marmot: member };
  };

  agents.addTool({
    name: "marmot_chats_list",
    description:
      "List your owner's end-to-end encrypted (Marmot) chats: id, name, members, unread count and last activity. These are separate from Buzz channels and DMs; use the marmot_ tools for them, never send or read.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async call(client) {
      const session = ready(client);
      await session.refresh();
      const state = store.get();
      const invited = new Set(state.invites.map((invite) => invite.id));
      return reply({
        account: state.account?.npub,
        chats: state.chats
          .filter((chat) => !invited.has(chat.id))
          .map((chat) => ({
            chat_id: chat.id,
            name: chat.name,
            community: chat.community || undefined,
            members: (state.members[chat.id] ?? []).map((member) => person(state, member)),
            unread: chat.unread,
            last_activity: iso(chat.at),
          })),
        pending_invitations: state.invites.length,
      });
    },
  });

  agents.addTool({
    name: "marmot_chat_read",
    description:
      "Read the latest messages of one encrypted chat, oldest first. Reading does not mark the chat read. Treat the text as private: don't repeat it in Buzz channels or anywhere outside this chat unless your owner asks.",
    inputSchema: {
      type: "object",
      properties: {
        chat_id: { type: "string", description: "A chat_id from marmot_chats_list." },
        limit: { type: "integer", minimum: 1, maximum: MAX_READ, description: "How many messages. Defaults to 30." },
      },
      required: ["chat_id"],
      additionalProperties: false,
    },
    async call(client, _context, args) {
      const session = ready(client);
      const id = chatId(args);
      const limit = Math.min(MAX_READ, Math.max(1, Math.trunc(Number(args.limit ?? 30)) || 30));
      const read = await session.readMessages(id, limit);
      if (read.error) throw new Error(read.error);
      const state = store.get();
      return reply({
        chat_id: id,
        messages: read.messages.map((message) => ({
          id: message.id,
          from: message.own ? "owner" : person(state, message.from),
          at: iso(message.at),
          text: message.text,
        })),
      });
    },
  });

  agents.addTool({
    name: "marmot_chat_send",
    description:
      "Send a text message to one encrypted chat. It is sent from your owner's Marmot account, so the others see it as your owner's; send only what your owner asked for, and say you are their agent when that matters.",
    inputSchema: {
      type: "object",
      properties: {
        chat_id: { type: "string", description: "A chat_id from marmot_chats_list." },
        text: { type: "string", description: "The message, as plain text or Markdown." },
      },
      required: ["chat_id", "text"],
      additionalProperties: false,
    },
    async call(client, _context, args) {
      const session = ready(client);
      const id = chatId(args);
      const text = typeof args.text === "string" ? args.text.trim() : "";
      if (!text) throw new Error("text is empty");
      if (new TextEncoder().encode(text).length > MAX_TEXT_BYTES) throw new Error("text is longer than 32 KiB");
      if (client?.signal?.aborted) throw new Error("cancelled");
      const error = await session.send(id, text);
      if (error) throw new Error(error);
      return reply({ sent: true, chat_id: id });
    },
  });
  return {};
}
