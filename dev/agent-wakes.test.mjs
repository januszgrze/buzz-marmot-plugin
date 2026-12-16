import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentWakes } from "../src/agents/wakes.js";

const OWNER = "a1".repeat(32);
const AGENT = "a2".repeat(32);
const ROOT = "a3".repeat(32);

// Exercise polling and destination registration with Buzz's address contract,
// without a live daemon, relay, or model invocation.
function fixture(t, { guarded = true, refused = false, destination, soloKnown = true } = {}) {
  let tick;
  t.mock.method(globalThis, "setInterval", (fn) => (tick = fn, 1));
  const calls = [];
  const messages = [{ id: "old", from: OWNER, own: false }];
  const account = { id: "account", ...(destination && { wake: destination }) };
  let accounts = { agents: { [AGENT]: account } };
  let failures = 0;
  const agents = {
    supportsGuardedWake: guarded,
    snapshot: () => ({ agents: [{ pubkey: AGENT, key: AGENT, owner: OWNER, place: "here" }] }),
    wake(key, target, options) {
      assert.equal(key, AGENT);
      assert.ok(target.root || soloKnown || target.topLevel === true, "wake needs a root, a known Solo chat, or topLevel: true");
      if (options && refused) return Promise.resolve({ status: "dropped", reason: "refused" });
      if (failures) { failures--; throw new Error("temporarily unavailable"); }
      calls.push(target);
      return options ? Promise.resolve({ status: "delivered" }) : undefined;
    },
  };
  const env = {
    ctx: { reflect: { get: () => agents }, effect: (start) => start() },
    store: { get: () => ({ phase: "ready" }) },
    viewer: () => OWNER,
    agentsAllowed: () => true,
    accountsOf: () => accounts,
    setAccounts: (_, patch) => { accounts = { ...accounts, ...patch }; },
    loadDirectory: async () => {},
    session: { agent: () => ({
      chats: async () => ({ invites: [], chats: [{ id: "chat", at: messages.length }] }),
      read: async () => ({ messages: [...messages] }),
    }) },
  };
  const { agentWakes } = createAgentWakes(env);
  return {
    calls,
    place: (context) => agentWakes.place(AGENT, context),
    message: () => messages.push({ id: `message-${messages.length}`, from: OWNER, own: false }),
    failNext: () => { failures = 1; },
    poll: async () => {
      tick();
      // Drain the asynchronous poll's promise chain.
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

for (const guarded of [true, false]) {
  for (const threaded of [true, false]) {
    test(`new message wakes ${threaded ? "thread" : "personal chat"}, guarded=${guarded}`, async (t) => {
      const f = fixture(t, { guarded });
      f.place({ channel: "channel", ...(threaded ? { root: ROOT } : { topLevel: true }) });
      await f.poll();
      assert.equal(f.calls.length, 0, "existing messages form the baseline");
      f.message();
      await f.poll();
      assert.equal(f.calls.length, 1);
      assert.equal(f.calls[0].channel, "channel");
      assert.equal(f.calls[0].root, threaded ? ROOT : undefined);
      assert.equal(f.calls[0].topLevel, threaded ? undefined : true);
      await f.poll();
      assert.equal(f.calls.length, 1, "a delivered message does not wake twice");
    });
  }
}

test("previously saved channel-only destinations work without another tool call", async (t) => {
  const f = fixture(t, { destination: { channel: "channel" } });
  await f.poll();
  f.message();
  await f.poll();
  assert.equal(f.calls[0]?.topLevel, true);
});

test("explicit top-level target works while Solo metadata is unavailable", async (t) => {
  const f = fixture(t, { destination: { channel: "channel" }, soloKnown: false });
  await f.poll();
  f.message();
  await f.poll();
  assert.equal(f.calls.length, 1);
});

test("a refused guarded wake falls back to a valid top-level wake", async (t) => {
  const f = fixture(t, { refused: true, destination: { channel: "channel" } });
  await f.poll();
  f.message();
  await f.poll();
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].topLevel, true);
});

test("a failed unguarded wake is retried without losing the message", async (t) => {
  const f = fixture(t, { guarded: false, destination: { channel: "channel" } });
  await f.poll();
  f.failNext();
  f.message();
  await f.poll();
  assert.equal(f.calls.length, 0);
  await f.poll();
  assert.equal(f.calls.length, 1);
});
