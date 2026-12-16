import assert from "node:assert/strict";
import { test } from "node:test";
import { createBinding } from "../src/binding/directory.js";
import { otherMembers } from "../src/marmot/rows.js";
import { createNames } from "../src/people/names.js";
import { createEntries } from "../src/surfaces/entries.js";

const OWNER = "b1".repeat(32);
const AGENT = "b2".repeat(32);
const OWNER_ACCOUNT = "c1".repeat(32);
const AGENT_ACCOUNT = "c2".repeat(32);
const STRANGER_ACCOUNT = "c3".repeat(32);
const PICTURE = "https://cdn.example/agent.png";

// `wn groups members` in the owner's home: the agent's account lives there too.
const roster = [
  { member_id: OWNER_ACCOUNT, local: true },
  { member_id: AGENT_ACCOUNT, local: true },
];

test("members leave out only the reading account, not every local one", () => {
  assert.deepEqual(otherMembers(roster, OWNER_ACCOUNT), [AGENT_ACCOUNT]);
  assert.deepEqual(otherMembers(roster, AGENT_ACCOUNT), [OWNER_ACCOUNT]);
  assert.deepEqual(otherMembers([{ member_id: "not hex" }], OWNER_ACCOUNT), []);
});

function fixture(chats) {
  let state = { phase: "ready", chats, invites: [], members: {}, directory: {} };
  const profiles = new Map([[AGENT, { name: "Chief of Staff", picture: PICTURE }]]);
  const relay = { readRemote: async () => [], media: (url) => url, profiles: { snapshot: () => profiles } };
  const env = {
    ctx: { reflect: { get: () => undefined } },
    store: { get: () => state, set: (patch) => (state = { ...state, ...patch }) },
    relaySession: () => relay,
    viewer: () => OWNER,
    accountsOf: () => ({ owner: OWNER_ACCOUNT, agents: { [AGENT]: { id: AGENT_ACCOUNT, npub: "npub1agent" } } }),
    agentsAllowed: () => true,
    prefs: { get: () => ({ untagged: true }) },
    isMuted: () => false,
    emptyProfiles: new Map(),
    activeCommunity: () => "community",
    inView: () => true,
  };
  Object.assign(env, createNames(env), createBinding(env));
  return { env, members: (id, list) => (state = { ...state, members: { ...state.members, [id]: list } }) };
}

test("a chat with the owner's own agent shows the agent's picture", async () => {
  const { env, members } = fixture([{ id: "agent", name: "Chief of Staff", unread: 0, at: 2 }]);
  members("agent", otherMembers(roster, OWNER_ACCOUNT));
  // No relay serves the owner's agent list yet.
  await env.loadDirectory();
  const [entry] = createEntries(env).entries();
  assert.equal(entry.title, "Chief of Staff");
  assert.equal(entry.src, PICTURE);
});

test("an unknown peer keeps the letter fallback", async () => {
  const { env, members } = fixture([{ id: "stranger", name: "Someone", unread: 0, at: 1 }]);
  members("stranger", [STRANGER_ACCOUNT]);
  await env.loadDirectory();
  const [entry] = createEntries(env).entries();
  assert.equal(entry.title, "Someone");
  assert.equal(entry.src, undefined);
});
