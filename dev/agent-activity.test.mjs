// Unit tests for "<Agent> is working" in encrypted chats, with Buzz's local
// agent activity, its agents service and wn faked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentActivity, newMessageWake, wokenFor, workingIn } from "../src/agents/activity.js";
import { createAgentTools } from "../src/agents/tools.js";

const OWNER = "a1".repeat(32);
const AGENT = "a2".repeat(32);
const OTHER = "a3".repeat(32);
const CHAT = "c1".repeat(16);
const ELSEWHERE = "c2".repeat(16);
const SOLO = "2ecc6907-1169-435d-be10-31a676273884";

const row = (patch) => ({ agent: AGENT, channelId: SOLO, state: "working", startedAt: 1_000, ...patch });

test("the wake text names its chat", () => {
  assert.equal(wokenFor(newMessageWake(CHAT)), CHAT);
  assert.equal(wokenFor(`You were invited to an encrypted (Marmot) chat, chat_id ${CHAT}.`), undefined);
  assert.equal(wokenFor(undefined), undefined);
});

test("a turn a wake for the chat began is at work in that chat until it settles", () => {
  const woken = row({ requestText: newMessageWake(CHAT) });
  assert.deepEqual(workingIn(CHAT, [woken], new Map()), [AGENT]);
  assert.deepEqual(workingIn(CHAT, [{ ...woken, state: "waiting" }], new Map()), [AGENT]);
  assert.deepEqual(workingIn(ELSEWHERE, [woken], new Map()), []);
  for (const state of ["done", "error", "stopped", "superseded"])
    assert.deepEqual(workingIn(CHAT, [{ ...woken, state }], new Map()), []);
});

test("a read counts for the turn it happened in, in that conversation", () => {
  const seen = new Map([[`${AGENT}:${CHAT}`, { channel: SOLO, at: 2_000 }]]);
  assert.deepEqual(workingIn(CHAT, [row()], seen), [AGENT]);
  assert.deepEqual(workingIn(CHAT, [row({ channelId: "another-channel" })], seen), []);
  assert.deepEqual(workingIn(CHAT, [row({ startedAt: 3_000 })], seen), [], "a later turn there");
  assert.deepEqual(workingIn(CHAT, [row({ agent: OTHER })], seen), []);
});

test("answering the chat ends it, until the agent reads or is woken again", () => {
  const seen = new Map([[`${AGENT}:${CHAT}`, { channel: SOLO, at: 2_000, sent: 2_500 }]]);
  const woken = row({ requestText: newMessageWake(CHAT) });
  assert.deepEqual(workingIn(CHAT, [row(), woken], seen), []);
  seen.get(`${AGENT}:${CHAT}`).at = 3_000;
  assert.deepEqual(workingIn(CHAT, [row()], seen), [AGENT]);
  seen.get(`${AGENT}:${CHAT}`).at = 2_000;
  assert.deepEqual(workingIn(CHAT, [{ ...woken, startedAt: 2_600 }], seen), [AGENT]);
});

test("each agent is listed once", () => {
  const woken = row({ requestText: newMessageWake(CHAT) });
  assert.deepEqual(workingIn(CHAT, [woken, woken, { ...woken, agent: OTHER }], new Map()), [AGENT, OTHER]);
});

const React = {
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useSyncExternalStore: (subscribe, get) => get(),
};

function fixture(local = []) {
  const tools = new Map();
  const agents = { addTool: (tool) => tools.set(tool.name, tool) };
  const env = {
    React,
    ctx: { reflect: { get: () => agents } },
    store: { get: () => ({ phase: "ready", directory: {} }) },
    viewer: () => OWNER,
    agentsAllowed: () => true,
    buzzOf: (_, member) => member,
    ensureAgentAccount: async () => ({ id: "account", npub: "npub1agent" }),
    session: {
      agent: () => ({
        chats: async () => ({ invites: [], chats: [{ id: CHAT, at: 1 }] }),
        read: async () => ({ messages: [{ id: "m1", from: OTHER, own: false, text: "hi", at: 1 }] }),
        send: async () => ({}),
      }),
    },
  };
  Object.assign(env, createAgentActivity(env));
  createAgentTools(env);
  const client = { pubkey: AGENT, key: AGENT, owner: OWNER };
  const context = { channel: SOLO, topLevel: true };
  const relay = { agentActivity: { snapshot: () => ({ local }), subscribe: () => () => {} } };
  return {
    working: (on = relay) => env.useWorkingAgents(on, CHAT),
    call: (name, args) => tools.get(name).call(client, context, { chat_id: CHAT, ...args }),
  };
}

test("marmot_chat_read shows the agent at work in the chat, and marmot_chat_send ends it", async () => {
  const f = fixture([row({ startedAt: Date.now() - 1 })]);
  assert.deepEqual(f.working(), []);
  await f.call("marmot_chat_read");
  assert.deepEqual(f.working(), [AGENT]);
  await f.call("marmot_chat_send", { text: "hello" });
  assert.deepEqual(f.working(), []);
});

test("a host without local agent activity shows nobody at work", async () => {
  const f = fixture([row({ requestText: newMessageWake(CHAT) })]);
  assert.deepEqual(f.working(), [AGENT]);
  assert.deepEqual(f.working({}), []);
  assert.deepEqual(f.working(null), []);
});
