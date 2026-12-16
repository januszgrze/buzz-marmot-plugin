// Tools that let the owner's Buzz agents use encrypted chats. Each agent has
// its own Marmot account (src/agents/accounts.js): it is in a chat only once
// someone invites it, and its messages are its own, not its owner's. Off
// until the owner allows it.
import { BINDING_D, BINDING_KIND, HEX, HEX_KEY } from "../shared/constants.js";
import { iso } from "../shared/format.js";

const MAX_READ = 200;
const MAX_TEXT_BYTES = 32 * 1024;

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAgentTools(env) {
  const { ctx, store, agentsAllowed, viewer, buzzOf, ensureAgentAccount } = env;
  const agents = ctx.reflect.get("agents");
  if (typeof agents?.addTool !== "function") return {};
  // Agents whose own signed binding went out in this run of the plugin.
  const bound = new Set();

  /** Publishes the agent's Marmot ID under its own Buzz key, which outranks
   * its owner's list. The tools work without it. */
  async function bind(client, account) {
    const key = `${client.pubkey}:${account.id}`;
    if (bound.has(key) || typeof client.publish !== "function") return;
    bound.add(key);
    try {
      await client.publish({
        kind: BINDING_KIND,
        content: JSON.stringify({ v: 1, account: account.id, npub: account.npub }),
        tags: [
          ["d", BINDING_D],
          ["alt", "Marmot encrypted chats key for this Buzz identity"],
        ],
      });
    } catch {
      bound.delete(key);
    }
  }

  /** The calling agent's own account and its chat actions, or a tool error
   * saying why there is none. */
  async function ready(client, context) {
    if (!agentsAllowed(viewer()))
      throw new Error(
        "Encrypted chats are closed to agents. Your owner can allow it in Settings → Plugins → Encrypted chats.",
      );
    // Agent accounts live in the signed-in identity's home; only its own agents get one.
    if (client?.owner !== viewer()) throw new Error("Encrypted chats belong to another Buzz identity.");
    if (!HEX_KEY.test(client.pubkey ?? "")) throw new Error("This agent has no Buzz identity to hold a Marmot account.");
    const state = store.get();
    if (state.phase !== "ready" || !env.session)
      throw new Error(`Encrypted chats are not ready: ${state.error?.message ?? (state.step || "starting")}`);
    const account = await ensureAgentAccount(client.pubkey);
    if (account.error) throw new Error(`Could not set up your Marmot account: ${account.error}`);
    void bind(client, account);
    env.agentWakes?.place(client.pubkey, context, client.key);
    return { account, as: env.session.agent(account.id) };
  }

  /** `args.chat_id`, checked against the agent's own chats. */
  async function chatId(as, args) {
    const id = args.chat_id;
    if (typeof id !== "string" || !HEX.test(id)) throw new Error("chat_id must be an id from marmot_chats_list");
    const listed = await as.chats();
    if (listed.error) throw new Error(listed.error);
    if (!listed.chats.some((chat) => chat.id === id))
      throw new Error(
        listed.invites.some((invite) => invite.id === id)
          ? "That chat is an invitation you haven't accepted; see marmot_chat_accept."
          : "You are in no encrypted chat with that id; see marmot_chats_list.",
      );
    return id;
  }

  const reply = (value) => JSON.stringify(value, null, 2);
  /** A Marmot member as the Buzz pubkey bound to it, when one is. */
  const person = (state, member) => {
    const buzz = buzzOf(state, member);
    return buzz === member ? { marmot: member } : { buzz, marmot: member };
  };
  const chatIdSchema = { type: "string", description: "A chat_id from marmot_chats_list." };

  agents.addTool({
    name: "marmot_chats_list",
    description:
      "List the end-to-end encrypted (Marmot) chats you are in, and your pending invitations, with your own Marmot ID. You have your own Marmot account, separate from your owner's: you see only chats someone invited you to. These are separate from Buzz channels and DMs; use the marmot_ tools for them, never send or read.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async call(client, context) {
      const { account, as } = await ready(client, context);
      const listed = await as.chats();
      if (listed.error) throw new Error(listed.error);
      const state = store.get();
      const row = async (chat) => ({
        chat_id: chat.id,
        name: chat.name,
        community: chat.community || undefined,
        members: ((await as.members(chat.id)).members ?? []).map((member) => person(state, member)),
        unread: chat.unread,
        last_activity: iso(chat.at),
      });
      return reply({
        your_marmot_id: account.npub,
        chats: await Promise.all(listed.chats.map(row)),
        invitations: listed.invites.map((invite) => ({ chat_id: invite.id, name: invite.name })),
      });
    },
  });

  agents.addTool({
    name: "marmot_chat_accept",
    description:
      "Accept one of your pending invitations from marmot_chats_list, joining that encrypted chat. Accept only invitations your owner expects.",
    inputSchema: { type: "object", properties: { chat_id: chatIdSchema }, required: ["chat_id"], additionalProperties: false },
    async call(client, context, args) {
      const { as } = await ready(client, context);
      const id = args.chat_id;
      const listed = await as.chats();
      if (listed.error) throw new Error(listed.error);
      if (typeof id !== "string" || !listed.invites.some((invite) => invite.id === id))
        throw new Error("You have no invitation with that id; see marmot_chats_list.");
      const accepted = await as.accept(id);
      if (accepted.error) throw new Error(accepted.error);
      return reply({ accepted: true, chat_id: id });
    },
  });

  agents.addTool({
    name: "marmot_chat_read",
    description:
      "Read the latest messages of one encrypted chat you are in, oldest first. Treat the text as private: don't repeat it in Buzz channels or anywhere outside this chat unless your owner asks.",
    inputSchema: {
      type: "object",
      properties: {
        chat_id: chatIdSchema,
        limit: { type: "integer", minimum: 1, maximum: MAX_READ, description: "How many messages. Defaults to 30." },
      },
      required: ["chat_id"],
      additionalProperties: false,
    },
    async call(client, context, args) {
      const { as } = await ready(client, context);
      const id = await chatId(as, args);
      const limit = Math.min(MAX_READ, Math.max(1, Math.trunc(Number(args.limit ?? 30)) || 30));
      const read = await as.read(id, limit);
      if (read.error) throw new Error(read.error);
      env.agentWakes?.read(client.pubkey, id, read.messages.at(-1)?.id);
      env.agentActivity?.read(client.pubkey, id, context?.channel);
      const state = store.get();
      return reply({
        chat_id: id,
        messages: read.messages.map((message) => ({
          id: message.id,
          from: message.own ? "you" : person(state, message.from),
          at: iso(message.at),
          text: message.text,
          ...(message.replyTo && { reply_to: message.replyTo }),
        })),
      });
    },
  });

  agents.addTool({
    name: "marmot_chat_send",
    description:
      "Send a text message to one encrypted chat you are in. It is sent from your own Marmot account, so the others see it as yours, not your owner's.",
    inputSchema: {
      type: "object",
      properties: {
        chat_id: chatIdSchema,
        text: { type: "string", description: "The message, as plain text or Markdown." },
        reply_to: { type: "string", pattern: "^[0-9a-f]{64}$", description: "Optional: the id of a message from marmot_chat_read to reply to." },
      },
      required: ["chat_id", "text"],
      additionalProperties: false,
    },
    async call(client, context, args) {
      const { as } = await ready(client, context);
      const id = await chatId(as, args);
      const text = typeof args.text === "string" ? args.text.trim() : "";
      if (!text) throw new Error("text is empty");
      if (new TextEncoder().encode(text).length > MAX_TEXT_BYTES) throw new Error("text is longer than 32 KiB");
      if (args.reply_to !== undefined && !HEX_KEY.test(args.reply_to)) throw new Error("reply_to must be a message id from marmot_chat_read");
      if (client?.signal?.aborted) throw new Error("cancelled");
      const sent = await as.send(id, text, args.reply_to);
      if (sent.error) throw new Error(sent.error);
      return reply({ sent: true, chat_id: id });
    },
  });

  agents.addTool({
    name: "marmot_wake_status",
    description:
      "Show how the plugin last checked your encrypted chats to wake you for new messages: when it checked, why it skipped you, what it decided per chat, where it wakes you and how your last wake went. No message text. Use it when your owner asks why you weren't woken.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async call(client, context) {
      await ready(client, context);
      return reply(env.agentWakes?.status(client.pubkey) ?? { wakes: "This Buzz can't wake agents for plugins." });
    },
  });
  return {};
}
