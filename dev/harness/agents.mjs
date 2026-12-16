// Agent tools: closed until the owner allows them in Settings. Each agent has
// its own Marmot account: it accepts its own invites, and reads and sends as itself.
import { AGENTS_D, AGENT_BUZZ, BINDING_D, PEER_BUZZ, TAG_A, VIEWER, log } from "./config.mjs";
import { events, publish } from "./relay.mjs";
import { agentTools, kit, rowIds } from "./buzz.mjs";
import { h } from "./dom.mjs";
import { click, waitFor } from "./assert.mjs";
import { peer } from "./wn.mjs";

const published = [];
const client = {
  owner: VIEWER,
  pubkey: AGENT_BUZZ,
  signal: new AbortController().signal,
  publish: async (event) => (published.push(event), publish(AGENT_BUZZ, event)),
};
const call = async (name, args = {}, as = client) => JSON.parse(await agentTools.get(name).call(as, {}, args));
/** `waitFor` for a check that has to call a tool. */
async function until(what, check, timeoutMs) {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}
const refused = async (what, run) => {
  try {
    await run();
  } catch (error) {
    return error.message;
  }
  throw new Error(`${what} was not refused`);
};

/** The tools for the viewer's agent; `peerGroup` is the owner's chat, `bound` the owner's binding. */
export async function checkAgentTools(peerGroup, bound) {
  const names = [...agentTools.keys()].sort().join();
  if (names !== "marmot_chat_accept,marmot_chat_read,marmot_chat_send,marmot_chats_list") throw new Error(`agent tools: ${names}`);
  for (const tool of agentTools.values())
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(tool.name) || tool.inputSchema.additionalProperties !== false)
      throw new Error(`agent tool ${tool.name} is malformed`);

  const closed = await refused("a call before the owner allowed agents", () => call("marmot_chats_list"));
  if (!/Settings/.test(closed)) throw new Error(`closed: ${closed}`);
  const toggle = document.querySelector("#settings input[type=checkbox]");
  if (!toggle || toggle.checked) throw new Error("the agents setting is missing or already on");
  click(toggle);
  await waitFor("the agents setting to turn on", () => document.querySelector("#settings input[type=checkbox]").checked, 5_000);

  // The same setting drawn with Buzz's own settings rows and Switch.
  const row = (props) => h("div", null, props.title, props.subtitle, props.trailing);
  const hostRows = {
    SettingsGroup: (props) => h("div", null, props.children),
    PreferenceRow: row,
    Switch: (props) =>
      h("button", { type: "button", role: "switch", "aria-label": props["aria-label"], "aria-checked": String(!!props.checked), onClick: () => props.onCheckedChange(!props.checked) }),
  };
  Object.assign(kit, hostRows);
  click(document.querySelector("#settings input[type=checkbox]"));
  const hostSwitch = () => document.querySelector('#settings [role=switch][aria-label="Let my agents use encrypted chats"]');
  await waitFor("Buzz's Switch for the agents setting, off", () => hostSwitch()?.getAttribute("aria-checked") === "false", 5_000);
  await refused("a call after the owner turned agents off", () => call("marmot_chats_list"));
  click(hostSwitch());
  await waitFor("Buzz's Switch to turn on", () => hostSwitch()?.getAttribute("aria-checked") === "true", 5_000);
  for (const name of Object.keys(hostRows)) delete kit[name];

  const unowned = await refused("an agent with no owner", () => call("marmot_chats_list", {}, { owner: undefined }));
  if (!/another Buzz identity/.test(unowned)) throw new Error(`unowned: ${unowned}`);
  const stranger = await refused("another owner's agent", () => call("marmot_chats_list", {}, { owner: PEER_BUZZ }));
  if (!/another Buzz identity/.test(stranger)) throw new Error(`stranger: ${stranger}`);

  // The agent got its own account when Buzz listed it, and the owner published it.
  const listEvent = await waitFor("the owner's list of agent accounts", () =>
    events.findLast((e) => e.pubkey === VIEWER && e.kind === 30315 && e.tags.some((t) => t[0] === "d" && t[1] === AGENTS_D) && JSON.parse(e.content).agents[AGENT_BUZZ]),
  );
  const listedAgent = JSON.parse(listEvent.content).agents[AGENT_BUZZ];
  if (listedAgent.account === bound.account) throw new Error("the agent shares its owner's Marmot account");

  const first = await call("marmot_chats_list");
  if (first.your_marmot_id !== listedAgent.npub) throw new Error(`the agent's Marmot ID: ${JSON.stringify(first)}`);
  // A reused harness home keeps the agent's account and its chats from earlier runs.
  if (first.chats.some((c) => c.chat_id === peerGroup)) throw new Error(`the agent lists its owner's chat: ${JSON.stringify(first)}`);
  const own = await waitFor("the agent's own signed binding", () => published.find((e) => e.kind === 30315 && e.tags.some((t) => t[1] === BINDING_D)), 5_000);
  if (JSON.parse(own.content).account !== listedAgent.account) throw new Error("the agent's binding names another account");
  const notIn = await refused("the owner's chat", () => call("marmot_chat_read", { chat_id: peerGroup }));
  if (!/no encrypted chat/.test(notIn)) throw new Error(`owner's chat: ${notIn}`);

  // The peer invites the agent; the agent accepts, reads and answers as itself.
  const group = peer("groups", "create", `--description=${TAG_A}`, "agent chat", listedAgent.npub).group_id;
  const invited = await until("the agent's invitation", async () => (await call("marmot_chats_list")).invitations.find((i) => i.chat_id === group), 240_000);
  await refused("reading an unaccepted chat", () => call("marmot_chat_read", { chat_id: group }));
  await call("marmot_chat_accept", { chat_id: invited.chat_id });
  peer("messages", "send", "--group", group, "hello agent");
  await until("the agent to read the peer's message", async () => {
    const { messages } = await call("marmot_chat_read", { chat_id: group, limit: 5 });
    return messages.some((m) => m.text === "hello agent" && m.from.buzz === PEER_BUZZ);
  }, 60_000);
  const { chats } = await call("marmot_chats_list");
  if (chats.find((c) => c.chat_id === group)?.members[0]?.buzz !== PEER_BUZZ) throw new Error(`chats: ${JSON.stringify(chats)}`);
  await refused("an empty message", () => call("marmot_chat_send", { chat_id: group, text: "  " }));
  await call("marmot_chat_send", { chat_id: group, text: "sent by the agent itself" });
  await waitFor("peer to receive the agent's message from the agent's account", () =>
    peer("messages", "list", group, "--limit", "5").messages.some((m) => m.plaintext === "sent by the agent itself" && m.from === listedAgent.account), 30_000);
  const mine = await call("marmot_chat_read", { chat_id: group, limit: 1 });
  if (mine.messages[0]?.from !== "you") throw new Error(`read own: ${JSON.stringify(mine.messages)}`);
  if (rowIds().includes(group)) throw new Error("the agent's chat is listed among the owner's");
  log("agent tools: closed by default; the agent has its own account, accepts, reads and sends as itself");
}
