// Agent tools: closed until the owner allows them in Settings, then list,
// read and send in an encrypted chat as the owner's Marmot account.
import { PEER_BUZZ, VIEWER, log } from "./config.mjs";
import { agentTools } from "./buzz.mjs";
import { click, waitFor } from "./assert.mjs";
import { peer } from "./wn.mjs";

const client = { owner: VIEWER, signal: new AbortController().signal };
const call = async (name, args = {}, as = client) => JSON.parse(await agentTools.get(name).call(as, {}, args));
const refused = async (what, run) => {
  try {
    await run();
  } catch (error) {
    return error.message;
  }
  throw new Error(`${what} was not refused`);
};

/** The tools against `peerGroup`, an accepted chat with messages both ways. */
export async function checkAgentTools(peerGroup) {
  const names = [...agentTools.keys()].sort().join();
  if (names !== "marmot_chat_read,marmot_chat_send,marmot_chats_list") throw new Error(`agent tools: ${names}`);
  for (const tool of agentTools.values())
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(tool.name) || tool.inputSchema.additionalProperties !== false)
      throw new Error(`agent tool ${tool.name} is malformed`);

  const closed = await refused("a call before the owner allowed agents", () => call("marmot_chats_list"));
  if (!/Settings/.test(closed)) throw new Error(`closed: ${closed}`);
  const toggle = document.querySelector("#settings input[type=checkbox]");
  if (!toggle || toggle.checked) throw new Error("the agents setting is missing or already on");
  click(toggle);
  await waitFor("the agents setting to turn on", () => document.querySelector("#settings input[type=checkbox]").checked, 5_000);

  const stranger = await refused("another owner's agent", () => call("marmot_chats_list", {}, { owner: PEER_BUZZ }));
  if (!/another Buzz identity/.test(stranger)) throw new Error(`stranger: ${stranger}`);

  const { chats } = await call("marmot_chats_list");
  const chat = chats.find((entry) => entry.chat_id === peerGroup);
  if (!chat || chat.members[0]?.buzz !== PEER_BUZZ) throw new Error(`chats: ${JSON.stringify(chats)}`);

  const { messages } = await call("marmot_chat_read", { chat_id: peerGroup, limit: 10 });
  const texts = messages.map((message) => `${message.from === "owner" ? "owner" : message.from.buzz}: ${message.text}`);
  if (texts.join("|") !== `${PEER_BUZZ}: hello from the CLI peer|owner: hello back from the plugin`)
    throw new Error(`read: ${texts.join("|")}`);
  const one = await call("marmot_chat_read", { chat_id: peerGroup, limit: 1 });
  if (one.messages.length !== 1 || one.messages[0].text !== "hello back from the plugin")
    throw new Error(`read limit 1: ${JSON.stringify(one.messages)}`);

  const unknown = await refused("an unknown chat", () => call("marmot_chat_send", { chat_id: "00".repeat(16), text: "x" }));
  if (!/marmot_chats_list/.test(unknown)) throw new Error(`unknown chat: ${unknown}`);
  await refused("an empty message", () => call("marmot_chat_send", { chat_id: peerGroup, text: "  " }));
  await call("marmot_chat_send", { chat_id: peerGroup, text: "sent by the owner's agent" });
  await waitFor("peer to receive the agent's message", () => peer("messages", "list", peerGroup, "--limit", "5").messages.some((m) => m.plaintext === "sent by the owner's agent"), 30_000);
  await waitFor("the agent's message in the open chat", () =>
    [...document.querySelectorAll("[data-testid=message]")].some((m) => m.textContent === "sent by the owner's agent"),
  );
  log("agent tools: closed by default; list, read and send work once allowed");
}
