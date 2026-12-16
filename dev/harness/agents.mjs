// Agent tools: closed until the owner allows them in Settings. Each agent has
// its own Marmot account: it accepts its own invites, and reads and sends as itself.
import { AGENTS_D, AGENT_BUZZ, AWAY_AGENT_BUZZ, BINDING_D, PEER_BUZZ, TAG_A, VIEWER, log } from "./config.mjs";
import { events, publish } from "./relay.mjs";
import { agentTools, kit, rowIds, wakes } from "./buzz.mjs";
import { h } from "./dom.mjs";
import { click, waitFor } from "./assert.mjs";
import { ensurePeer, peer, pluginHome, reusedHome } from "./wn.mjs";

const agentLists = () => events.filter((e) => e.pubkey === VIEWER && e.kind === 30315 && e.tags.some((t) => t[0] === "d" && t[1] === AGENTS_D));
const listedNow = () => JSON.parse(agentLists().at(-1)?.content ?? "{}").agents ?? {};
/** The plugin home's accounts that name `agent` in their profile. */
const accountsFor = (agent) => pluginHome("accounts", "list").accounts.filter((a) => a.profile?.about === `buzz-agent:${agent}`);
const setAllowed = async (on) => {
  const toggle = document.querySelector("#settings input[type=checkbox]");
  if (toggle.checked !== on) click(toggle);
  await waitFor(`the agents setting to turn ${on ? "on" : "off"}`, () => document.querySelector("#settings input[type=checkbox]").checked === on, 5_000);
};

const published = [];
const client = {
  owner: VIEWER,
  pubkey: AGENT_BUZZ,
  signal: new AbortController().signal,
  publish: async (event) => (published.push(event), publish(AGENT_BUZZ, event)),
};
/** The Buzz thread the agent calls its tools from, and so is woken in. */
const WHERE = { channel: "agent-channel", root: "c7".repeat(32) };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wokenFor = (what, chat) => wakes.filter((w) => w.key === AGENT_BUZZ && w.channel === WHERE.channel && w.root === WHERE.root && w.text.startsWith(what) && w.text.includes(chat));
const call = async (name, args = {}, as = client) => JSON.parse(await agentTools.get(name).call(as, WHERE, args));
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
  if (names !== "marmot_chat_accept,marmot_chat_read,marmot_chat_send,marmot_chats_list,marmot_wake_status") throw new Error(`agent tools: ${names}`);
  for (const tool of agentTools.values())
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(tool.name) || tool.inputSchema.additionalProperties !== false)
      throw new Error(`agent tool ${tool.name} is malformed`);

  const closed = await refused("a call before the owner allowed agents", () => call("marmot_chats_list"));
  if (!/Settings/.test(closed)) throw new Error(`closed: ${closed}`);
  // With the setting never on: nothing published, and no account made for an agent.
  if (agentLists().length) throw new Error(`an agent list was published with the setting off: ${agentLists().at(-1).content}`);
  if (!reusedHome && pluginHome("accounts", "list").accounts.length !== 1) throw new Error("an agent account was made with the setting off");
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
  const listedAgent = await waitFor("the owner's list of agent accounts", () => listedNow()[AGENT_BUZZ]);
  if (listedAgent.account === bound.account) throw new Error("the agent shares its owner's Marmot account");
  // One account per agent that runs here, named in its profile. On a reused
  // home the plugin has no record of it and finds it by that name instead of
  // making a second one. An agent on another device gets none.
  const marked = accountsFor(AGENT_BUZZ);
  if (marked.length !== 1 || marked[0].account_id !== listedAgent.account) throw new Error(`accounts for the agent: ${JSON.stringify(marked)}`);
  if (listedNow()[AWAY_AGENT_BUZZ] || accountsFor(AWAY_AGENT_BUZZ).length) throw new Error("an agent on another device got an account here");
  if (pluginHome("accounts", "list").accounts.length !== 2) throw new Error("the plugin home holds extra accounts");

  const first = await call("marmot_chats_list");
  if (first.your_marmot_id !== listedAgent.npub) throw new Error(`the agent's Marmot ID: ${JSON.stringify(first)}`);
  // A reused harness home keeps the agent's account and its chats from earlier runs.
  if (first.chats.some((c) => c.chat_id === peerGroup) || (!reusedHome && (first.chats.length || first.invitations.length)))
    throw new Error(`a new agent already has chats: ${JSON.stringify(first)}`);
  const own = await waitFor("the agent's own signed binding", () => published.find((e) => e.kind === 30315 && e.tags.some((t) => t[1] === BINDING_D)), 5_000);
  if (JSON.parse(own.content).account !== listedAgent.account) throw new Error("the agent's binding names another account");
  const notIn = await refused("the owner's chat", () => call("marmot_chat_read", { chat_id: peerGroup }));
  if (!/no encrypted chat/.test(notIn)) throw new Error(`owner's chat: ${notIn}`);

  // The peer invites the agent; the agent accepts, reads and answers as itself.
  // What is there when the plugin first looks is not news; let it look.
  await sleep(15_000);
  const group = peer("groups", "create", `--description=${TAG_A}`, "agent chat", listedAgent.npub).group_id;
  const invited = await until("the agent's invitation", async () => (await call("marmot_chats_list")).invitations.find((i) => i.chat_id === group), 240_000);
  await waitFor("a wake for the invitation", () => wokenFor("You were invited", group).length === 1, 30_000);
  if (!(await call("marmot_chats_list")).invitations.some((i) => i.chat_id === group)) throw new Error("the invitation was accepted for the agent");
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

  // A message from someone else wakes the agent where it last used its tools,
  // without the message's text; a burst wakes it less than once per message,
  // and what the agent read or sent itself doesn't.
  await sleep(25_000);
  // "hello agent" woke it only if the watcher saw it before the agent read it.
  const before = wokenFor("New message", group).length;
  if (before > 1) throw new Error(`woken for what the agent read or sent: ${JSON.stringify(wakes)}`);
  for (const text of ["wake one", "wake two", "wake three"]) peer("messages", "send", "--group", group, text);
  await waitFor("a wake for the peer's messages", () => wokenFor("New message", group).length > before, 60_000);
  await sleep(25_000);
  const burst = wokenFor("New message", group);
  if (burst.length > before + 2 || burst.some((w) => /wake (one|two|three)|hello agent/.test(w.text))) throw new Error(`burst wakes: ${JSON.stringify(burst)}`);
  if (wakes.some((w) => w.key !== AGENT_BUZZ)) throw new Error(`another agent was woken: ${JSON.stringify(wakes)}`);
  if (wokenFor("You were invited", group).length !== 1) throw new Error("the invitation woke the agent again");

  // Also exercise a Solo destination without losing the threaded checks above.
  await agentTools.get("marmot_chats_list").call(client, { channel: "agent-solo-channel", topLevel: true }, {});
  peer("messages", "send", "--group", group, "wake in Solo");
  await waitFor("a wake in the agent's Solo chat", () => wakes.some((w) =>
    w.key === AGENT_BUZZ && w.channel === "agent-solo-channel" && !w.root && w.topLevel === true && w.text.includes(group)), 60_000);
  // Restore the thread for the remaining lifecycle checks.
  await call("marmot_chats_list");

  // Off again: the tools close and the agent leaves the published list; its
  // account stays, and is listed again when the setting comes back on.
  await setAllowed(false);
  await waitFor("the agent to leave the published list", () => !listedNow()[AGENT_BUZZ], 30_000);
  await refused("a call with the setting off again", () => call("marmot_chats_list"));
  if (accountsFor(AGENT_BUZZ).length !== 1) throw new Error("turning the setting off removed the agent's account");
  // What arrives with the setting off wakes nobody, also not once it is on again.
  await sleep(12_000);
  peer("messages", "send", "--group", group, "while off");
  await sleep(25_000);
  await setAllowed(true);
  await waitFor("the agent back on the published list", () => listedNow()[AGENT_BUZZ]?.account === listedAgent.account, 30_000);
  if ((await call("marmot_chats_list")).your_marmot_id !== listedAgent.npub) throw new Error("the agent changed accounts");
  await sleep(25_000);
  if (wokenFor("New message", group).length !== burst.length) throw new Error("woken for a message from while the setting was off");
  peer("messages", "send", "--group", group, "on again");
  await waitFor("a wake once the setting is on again", () => wokenFor("New message", group).length === burst.length + 1, 60_000);
  // Someone lists the peer's account as their agent's: agents don't wake each other.
  const total = wokenFor("New message", group).length;
  const them = ensurePeer();
  publish("d1".repeat(32), { kind: 30315, content: JSON.stringify({ v: 1, agents: { ["d2".repeat(32)]: { account: them.id, npub: them.npub } } }), tags: [["d", AGENTS_D]] });
  peer("messages", "send", "--group", group, "from an agent");
  await sleep(30_000);
  if (wokenFor("New message", group).length !== total) throw new Error("woken for a message from another owner's agent");
  log(`agent accounts: none with the setting off, one per agent here (${reusedHome ? "found again in a reused home" : "new"}), none for an agent elsewhere`);
  log("agent wakes: for an invitation (not accepted) and for others' messages, in the agent's last Buzz conversation; none for its own, another owner's agent's, or with the setting off");
  log("agent tools: closed by default; the agent has its own account, accepts, reads and sends as itself");
}
