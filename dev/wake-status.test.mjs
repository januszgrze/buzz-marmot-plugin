// Unit tests for agent wakes' diagnostics (marmot_wake_status) and the
// membership a wake goes to, with Buzz's agents service and wn faked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentTools } from "../src/agents/tools.js";
import { createAgentWakes } from "../src/agents/wakes.js";

const OWNER = "a1".repeat(32);
const AGENT = "a2".repeat(32);
const PERSON = "b1".repeat(32);
const OTHER_AGENT = "b2".repeat(32);
const ROOT = "a3".repeat(32);
const SOLO = "2ecc6907-1169-435d-be10-31a676273884";
const SECRET = "the message text never shows";

function fixture(t, { wakeTarget = { channel: SOLO }, memberships, outcome = () => ({ status: "delivered" }), guarded = true } = {}) {
  let tick;
  t.mock.method(globalThis, "setInterval", (fn) => ((tick = fn), 1));
  const state = {
    phase: "ready",
    allowed: true,
    agentAccounts: [],
    chatsError: null,
    messages: [{ id: "m0", from: PERSON, own: false, text: SECRET }],
  };
  let accounts = { agents: { [AGENT]: { id: "c1".repeat(32), npub: "npub1agent", ...(wakeTarget && { wake: wakeTarget }) } } };
  const wakes = [];
  const tools = new Map();
  const agents = {
    supportsGuardedWake: guarded || undefined,
    addTool: (tool) => tools.set(tool.name, tool),
    snapshot: () => ({ status: "ready", running: memberships ?? [{ pubkey: AGENT, key: AGENT, owner: OWNER, place: "here" }], agents: [] }),
    find: () => undefined,
    wake(key, target, options) {
      wakes.push({ key, target, guarded: !!options });
      return options ? outcome(target) : undefined;
    },
  };
  const env = {
    ctx: { reflect: { get: () => agents }, effect: (start) => start() },
    store: { get: () => ({ phase: state.phase, agentAccounts: state.agentAccounts, directory: {} }) },
    viewer: () => OWNER,
    agentsAllowed: () => state.allowed,
    accountsOf: () => accounts,
    setAccounts: (_, patch) => (accounts = { ...accounts, ...patch }),
    loadDirectory: async () => {},
    buzzOf: (_, member) => member,
    ensureAgentAccount: async () => accounts.agents[AGENT],
    session: {
      agent: () => ({
        chats: async () =>
          state.chatsError ? { error: state.chatsError } : { invites: [], chats: [{ id: "chat", at: 1_700_000_000 + state.messages.length }] },
        read: async () => ({ messages: [...state.messages] }),
      }),
    },
  };
  Object.assign(env, createAgentWakes(env));
  createAgentTools(env);
  const client = { pubkey: AGENT, key: AGENT, owner: OWNER };
  return {
    state,
    wakes,
    status: () => env.agentWakes.status(AGENT),
    say: (from = PERSON, own = false) => state.messages.push({ id: `m${state.messages.length}`, from, own, text: SECRET }),
    place: (context, key = AGENT) => env.agentWakes.place(AGENT, context, key),
    tool: async (context = { channel: SOLO, topLevel: true }) => JSON.parse(await tools.get("marmot_wake_status").call(client, context, {})),
    callTool: (context = { channel: SOLO, topLevel: true }) => tools.get("marmot_wake_status").call(client, context, {}),
    poll: async () => {
      tick();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

const chat = (status) => status.chats.find((c) => c.chat_id === "chat");

test("before any check, the status says nothing was checked", (t) => {
  const f = fixture(t, { wakeTarget: null });
  assert.deepEqual(
    { last_poll: f.status().last_poll, last_check: f.status().last_check, wake_target: f.status().wake_target, chats: f.status().chats },
    { last_poll: null, last_check: null, wake_target: null, chats: [] },
  );
});

test("a skipped poll says why", async (t) => {
  const f = fixture(t);
  f.state.allowed = false;
  await f.poll();
  assert.equal(f.status().last_poll.skipped, "agents setting is off");
  f.state.allowed = true;
  f.state.phase = "starting";
  await f.poll();
  assert.equal(f.status().last_poll.skipped, "encrypted chats not ready: starting");
});

test("an agent that is skipped says why", async (t) => {
  for (const [membership, why] of [
    [{ place: "elsewhere" }, "runs elsewhere, not on this device"],
    [{ deleting: true }, "being deleted"],
  ]) {
    const f = fixture(t, { memberships: [{ pubkey: AGENT, key: AGENT, owner: OWNER, place: "here", ...membership }] });
    await f.poll();
    assert.equal(f.status().skipped, why);
  }
  const missing = fixture(t, { memberships: [] });
  await missing.poll();
  assert.equal(missing.status().skipped, "not among the agents Buzz runs here for you");
});

test("a failed chat list is the agent's skip reason", async (t) => {
  const f = fixture(t);
  f.state.chatsError = "daemon not running";
  await f.poll();
  assert.equal(f.status().skipped, "chats: daemon not running");
  assert.ok(f.status().last_poll.finished);
});

test("each chat's decision, and the wake, are reported without message text", async (t) => {
  const f = fixture(t);
  await f.poll();
  assert.equal(chat(f.status()).decision, "baseline: already there when watching started");
  f.say(AGENT, true);
  await f.poll();
  assert.equal(chat(f.status()).decision, "nothing new from people");
  f.say(OTHER_AGENT);
  f.state.agentAccounts = [OTHER_AGENT];
  await f.poll();
  assert.equal(chat(f.status()).decision, "only agents' messages");
  assert.equal(f.wakes.length, 0);
  f.say();
  await f.poll();
  const status = f.status();
  assert.equal(chat(status).decision, "woken");
  assert.equal(status.last_wake.chat_id, "chat");
  assert.equal(status.last_wake.outcome, "delivered");
  assert.deepEqual(status.wake_target, { channel: SOLO });
  assert.ok(!JSON.stringify(status).includes(SECRET));
});

test("a wake that is not taken says how it failed, and is tried again", async (t) => {
  for (const [outcome, said] of [
    [() => ({ status: "dropped", reason: "unavailable" }), "dropped: unavailable"],
    [() => Promise.reject(new Error("This copy of Buzz does not run that agent")), "error: This copy of Buzz does not run that agent"],
  ]) {
    const f = fixture(t, { outcome });
    await f.poll();
    f.say();
    await f.poll();
    assert.equal(chat(f.status()).decision, "not woken (see last_wake), tried again next check");
    assert.equal(f.status().last_wake.outcome, said);
    await f.poll();
    assert.equal(f.wakes.length, 2, "the chat stays news");
  }
});

test("without a saved wake target the status says so", async (t) => {
  const f = fixture(t, { wakeTarget: null });
  await f.poll();
  f.say();
  await f.poll();
  assert.match(f.status().last_wake.outcome, /^no wake target/);
  assert.equal(f.wakes.length, 0);
});

test("a refused guarded wake reports the plain wake sent instead", async (t) => {
  const f = fixture(t, { outcome: () => ({ status: "dropped", reason: "refused" }) });
  await f.poll();
  f.say();
  await f.poll();
  assert.equal(f.status().last_wake.outcome, "refused, plain wake sent");
  assert.equal(chat(f.status()).decision, "woken");
  assert.deepEqual(f.wakes.map((w) => w.guarded), [true, false]);
});

test("a wake Buzz has not answered shows as a check still running", async (t) => {
  const f = fixture(t, { outcome: () => new Promise(() => {}) });
  await f.poll();
  f.say();
  await f.poll();
  await f.poll();
  assert.ok(f.status().last_poll.still_running);
  assert.equal(f.status().last_poll.finished, undefined);
});

test("over the hourly limit the chat waits, and says so", async (t) => {
  const f = fixture(t);
  await f.poll();
  for (let i = 0; i < 20; i++) {
    f.say();
    await f.poll();
  }
  assert.equal(f.wakes.length, 20);
  f.say();
  await f.poll();
  assert.equal(f.wakes.length, 20);
  assert.equal(chat(f.status()).decision, "hourly wake limit reached");
});

test("a wake goes to the membership the agent used its tools in", async (t) => {
  const elsewhere = `${AGENT}@wss%3A%2F%2Fother.example`;
  const f = fixture(t, {
    wakeTarget: null,
    memberships: [
      { pubkey: AGENT, key: elsewhere, owner: OWNER, place: "here" },
      { pubkey: AGENT, key: AGENT, owner: OWNER, place: "here" },
    ],
  });
  f.place({ channel: SOLO, topLevel: true }, AGENT);
  await f.poll();
  f.say();
  await f.poll();
  assert.equal(f.wakes[0].key, AGENT);
  assert.deepEqual(f.wakes[0].target, { channel: SOLO, topLevel: true, text: f.wakes[0].target.text });
  assert.equal(f.status().wake_target.membership, AGENT);
  // A key that isn't this agent's is not kept.
  f.place({ channel: "thread-channel", root: ROOT }, OTHER_AGENT);
  assert.deepEqual(f.status().wake_target, { channel: "thread-channel", root: ROOT });
});

test("marmot_wake_status answers the calling agent and keeps the tools' readiness rules", async (t) => {
  const f = fixture(t, { wakeTarget: null });
  await f.poll();
  const status = await f.tool();
  assert.equal(status.checks_every_seconds, 10);
  assert.equal(status.guarded_wakes, true);
  // Like every marmot_ tool, calling it in a Solo chat saves where to wake the agent.
  assert.deepEqual(status.wake_target, { channel: SOLO, membership: AGENT });
  assert.equal(chat(status).decision, "baseline: already there when watching started");
  f.state.allowed = false;
  await assert.rejects(f.callTool(), /closed to agents/);
});
