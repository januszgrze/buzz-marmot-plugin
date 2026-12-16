import assert from "node:assert/strict";
import { test } from "node:test";
import { reactors } from "../src/conversation/reactions.js";
import { INITIAL, createSession } from "../src/marmot/session.js";
import { messageRow, reactionRows, toggled } from "../src/marmot/rows.js";
import { createStore } from "../src/shared/store.js";

const GROUP = "cd".repeat(16);
const ME = "a1".repeat(32);
const ANA = "a2".repeat(32);
const PARENT = "e1".repeat(32);
const TARGET = "e2".repeat(32);

test("a timeline row carries its reply and reactions", () => {
  const row = messageRow({
    message_id: TARGET,
    from: ANA,
    direction: "received",
    plaintext: "sure",
    kind: 9,
    timeline_at: 5,
    reply_to_message_id: PARENT,
    reply_preview: { message_id_hex: PARENT, sender: ME, plaintext: "lunch?" },
    reactions: {
      by_emoji: { "👍": [ANA, ME], "🎉": [ME] },
      user_reactions: [
        { emoji: "🎉", reacted_at: 1, sender: ME },
        { emoji: "👍", reacted_at: 2, sender: ANA },
        { emoji: "👍", reacted_at: 3, sender: ME },
      ],
    },
  });
  assert.equal(row.at, 5);
  assert.equal(row.replyTo, PARENT);
  assert.deepEqual(row.quote, { id: PARENT, from: ME, text: "lunch?" });
  assert.deepEqual(row.reactions, [
    { emoji: "🎉", senders: [ME] },
    { emoji: "👍", senders: [ANA, ME] },
  ]);
});

test("a raw record names its parent in a q tag and has no reactions", () => {
  const row = messageRow({ message_id: TARGET, from: ANA, plaintext: "hi", kind: 9, received_at: 2, tags: [["e", "x"], ["q", PARENT, "", ANA]] });
  assert.equal(row.replyTo, PARENT);
  assert.equal(row.quote, null);
  assert.deepEqual(row.reactions, []);
  assert.deepEqual(reactionRows({ by_emoji: { "👍": [] } }), []);
});

test("toggling a reaction adds or removes only yours", () => {
  const reactions = [{ emoji: "👍", senders: [ANA] }];
  assert.deepEqual(toggled(reactions, "👍", ME, true), [{ emoji: "👍", senders: [ANA, ME] }]);
  assert.deepEqual(toggled(reactions, "🎉", ME, true), [...reactions, { emoji: "🎉", senders: [ME] }]);
  assert.deepEqual(toggled([{ emoji: "🎉", senders: [ME] }], "🎉", ME, false), []);
  assert.deepEqual(reactors([ANA, ME], ME, () => "Ana"), ["You", "Ana"]);
});

function fakeHost(calls, { timeline = true } = {}) {
  const message = {
    message_id: TARGET,
    from: ANA,
    direction: "received",
    plaintext: "hello",
    kind: 9,
    received_at: 1,
    reactions: { by_emoji: { "👍": [ME], "🎉": [ME] }, user_reactions: [] },
  };
  const answer = (args) => {
    const command = args.slice(args.indexOf("--json") + 1).filter((arg) => arg !== "--account" && arg !== "acc");
    calls.push(command.join(" "));
    const [noun, verb] = command;
    if (noun === "daemon") return { running: true };
    if (noun === "accounts" && verb === "list") return { accounts: [{ account_id: "acc", npub: "npub1x", local_signing: true }] };
    if (noun === "accounts") return { relay_lists: { complete: true } };
    if (noun === "chats" && verb === "list") return { chats: [{ group_id: GROUP, unread_count: 0, activity_sort_at: 1 }] };
    if (noun === "groups") return { invites: [], members: [] };
    if (noun === "messages" && verb === "timeline") return timeline ? { messages: [message, { ...message, message_id: PARENT, deleted: true }] } : null;
    if (noun === "messages" && verb === "list") return { messages: [{ ...message, reactions: undefined }, { kind: 7, message_id: "r", plaintext: "👍" }] };
    return {};
  };
  return {
    spawn: async (_, { args, onStdout }) => {
      const streaming = args.includes("subscribe");
      const result = streaming ? null : answer(args);
      if (!streaming)
        onStdout(`${JSON.stringify(result === null ? { ok: false, error: { code: "unknown", message: "no" } } : { ok: true, result })}\n`);
      return { end: async () => {}, kill() {}, exited: streaming ? new Promise(() => {}) : Promise.resolve(0) };
    },
  };
}

async function started(t, options) {
  t.mock.method(globalThis, "setInterval", () => 0);
  // Node's own localStorage is an accessor that `t.mock.property` hangs on.
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {} } });
  t.after(() => (original ? Object.defineProperty(globalThis, "localStorage", original) : delete globalThis.localStorage));
  const calls = [];
  const store = createStore(INITIAL);
  const session = createSession(fakeHost(calls, options), "/home/y", store, { owner: () => "acc", ready() {}, poll() {}, author() {} });
  t.after(() => session.stop());
  await new Promise((resolve) => setTimeout(resolve, 20));
  // The account wn reports is "acc"; reactions name it as a hex sender.
  store.set({ account: { ...store.get().account, id: "acc" } });
  return { calls, store, session };
}

test("the timeline is read without deleted messages; an older wn lists raw messages", async (t) => {
  const { session, store } = await started(t);
  await session.openChat(GROUP);
  assert.deepEqual(store.get().messages[GROUP].map((m) => m.id), [TARGET]);
  const raw = await started(t, { timeline: false });
  await raw.session.openChat(GROUP);
  assert.deepEqual(raw.store.get().messages[GROUP].map((m) => m.text), ["hello"], "reaction records are not messages");
});

test("removing one reaction unreacts, then sends your others again", async (t) => {
  const { session, store, calls } = await started(t);
  store.set({ messages: { [GROUP]: [{ id: TARGET, reactions: [{ emoji: "👍", senders: ["acc"] }, { emoji: "🎉", senders: ["acc"] }] }] } });
  calls.length = 0;
  const pending = session.toggleReaction(GROUP, TARGET, "👍");
  assert.deepEqual(store.get().messages[GROUP][0].reactions, [{ emoji: "🎉", senders: ["acc"] }], "shown at once");
  assert.equal(await pending, null);
  assert.deepEqual(calls.slice(0, 2), [`messages unreact ${GROUP} ${TARGET}`, `messages react ${GROUP} ${TARGET} 🎉`]);
  calls.length = 0;
  await session.toggleReaction(GROUP, TARGET, "😂");
  assert.equal(calls[0], `messages react ${GROUP} ${TARGET} 😂`);
});

test("a reply is sent with --reply-to before its text", async (t) => {
  const { session, calls } = await started(t);
  calls.length = 0;
  assert.equal(await session.send(GROUP, "-1 from me", PARENT), null);
  assert.equal(calls[0], `messages send --group ${GROUP} --reply-to ${PARENT} -1 from me`);
});
