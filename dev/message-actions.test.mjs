import assert from "node:assert/strict";
import { test } from "node:test";
import { forwardText, nativeShown } from "../src/conversation/message-actions.js";
import { notify, writeClipboard } from "../src/shared/clipboard.js";
import { INITIAL, createSession } from "../src/marmot/session.js";
import { heldCount, readHeld, unreadFrom, withHeld } from "../src/marmot/unread.js";
import { createStore } from "../src/shared/store.js";

const GROUP = "ab".repeat(16);
const messages = [
  { id: "m1", own: false },
  { id: "m2", own: true },
  { id: "m3", own: false },
];

// Node's own localStorage is an accessor that `t.mock.property` hangs on.
function memoryStorage(t) {
  const saved = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, String(value)) },
  });
  t.after(() => (original ? Object.defineProperty(globalThis, "localStorage", original) : delete globalThis.localStorage));
}

test("a chat marked unread counts others' messages from the marked one", () => {
  assert.equal(heldCount(messages, "m1"), 2);
  assert.equal(heldCount(messages, "m3"), 1);
  // An own last message still leaves the chat unread.
  assert.equal(heldCount([{ id: "m1", own: true }], "m1"), 1);
  assert.equal(heldCount(messages, "gone"), 0);
});

test("held counts add to wn's unread and mark later messages", () => {
  const chats = [{ id: GROUP, unread: 1 }, { id: "other", unread: 0 }];
  assert.deepEqual(withHeld(chats, { [GROUP]: { from: "m2", count: 2 } }), [{ id: GROUP, unread: 3 }, chats[1]]);
  const mark = { from: "m2", count: 1 };
  assert.deepEqual(messages.map((m) => unreadFrom(messages, mark, m.id)), [false, true, true]);
  assert.equal(unreadFrom(messages, undefined, "m3"), false);
});

test("saved marks are read back only when well formed", (t) => {
  memoryStorage(t);
  localStorage.setItem("key", JSON.stringify({ a: { from: "m1", count: 2 }, b: { from: "m1", count: 0 }, c: "x" }));
  assert.deepEqual(readHeld("key"), { a: { from: "m1", count: 2 } });
  localStorage.setItem("key", "not json");
  assert.deepEqual(readHeld("key"), {});
});

test("a forward quotes the message under its author", () => {
  assert.equal(forwardText("Ana", "hi\n\nthere"), "Forwarded from Ana:\n\n> hi\n>\n> there");
});

// Just enough DOM for the clipboard and toast fallbacks.
function fakeDocument(t, { execCommand } = {}) {
  const appended = [];
  const element = (tag) => ({
    tag,
    style: {},
    children: [],
    attributes: {},
    setAttribute(key, value) { this.attributes[key] = value; },
    append(...nodes) { this.children.push(...nodes); },
    select() {},
    remove() { appended.splice(appended.indexOf(this), 1); },
  });
  const doc = {
    activeElement: { focus() {} },
    body: { append: (node) => appended.push(node) },
    createElement: element,
    ...(execCommand && { execCommand }),
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  t.after(() => (original ? Object.defineProperty(globalThis, "document", original) : delete globalThis.document));
  return appended;
}

test("copying prefers the host, then a copy inside the click, then the clipboard API", async (t) => {
  const written = [];
  await writeClipboard({ writeClipboardText: async (text) => written.push(["host", text]) }, "a");
  const commands = [];
  const appended = fakeDocument(t, { execCommand: (name) => (commands.push(name), true) });
  await writeClipboard({}, "b");
  assert.deepEqual(commands, ["copy"]);
  assert.equal(appended.length, 0, "the helper textarea is removed");
  Object.defineProperty(globalThis.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text) => written.push(["api", text]) },
  });
  t.after(() => delete globalThis.navigator.clipboard);
  globalThis.document.execCommand = () => false;
  await writeClipboard(undefined, "c");
  assert.deepEqual(written, [["host", "a"], ["api", "c"]]);
});

test("a toast uses the host's, else a card in Buzz's toast markup", (t) => {
  const shown = [];
  notify({ toast: (options) => shown.push(options) }, "Message copied");
  assert.deepEqual(shown, [{ message: "Message copied", tone: "success" }]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const appended = fakeDocument(t);
  notify(undefined, "Couldn’t copy", "error");
  const card = appended[0].children[0];
  assert.equal(card.className, "buzz-toast floating-surface");
  assert.equal(card.attributes.role, "alert");
  t.mock.timers.tick(6000);
  assert.equal(appended.length, 0);
});

test("Buzz's toolbar counts as shown only when it is on screen", (t) => {
  const frame = (bar) => ({ querySelector: () => bar });
  const bar = (open, opacity = "0") => ({ matches: () => open, opacity });
  globalThis.getComputedStyle = (it) => ({ opacity: it.opacity, visibility: "visible", display: "flex" });
  t.after(() => delete globalThis.getComputedStyle);
  assert.equal(nativeShown(frame(null)), false);
  assert.equal(nativeShown(frame(bar(true))), true);
  assert.equal(nativeShown(frame(bar(false))), false, "a closed floating bar is transparent");
  assert.equal(nativeShown(frame(bar(false, "1"))), true, "a bar laid out in place shows");
});

// A wn that answers the session's start-up and chat-list calls and records the rest.
function fakeHost(calls, unread) {
  const answer = (args) => {
    const command = args.slice(args.indexOf("--json") + 1).filter((arg) => arg !== "--account" && arg !== "acc");
    calls.push(command.join(" "));
    const [noun, verb] = command;
    if (noun === "daemon") return { running: true };
    if (noun === "accounts" && verb === "list") return { accounts: [{ account_id: "acc", npub: "npub1x", local_signing: true }] };
    if (noun === "accounts") return { relay_lists: { complete: true } };
    if (noun === "chats" && verb === "list-archived") return { chats: [] };
    if (noun === "chats" && verb === "list") return { chats: [{ group_id: GROUP, unread_count: unread(), activity_sort_at: 1 }] };
    if (noun === "groups" && verb === "invites") return { invites: [] };
    if (noun === "groups" && verb === "members") return { members: [] };
    if (noun === "messages") return { messages: [] };
    return {};
  };
  return {
    spawn: async (_, { args, onStdout }) => {
      const streaming = args.includes("subscribe");
      if (!streaming) onStdout(`${JSON.stringify({ ok: true, result: answer(args) })}\n`);
      return { end: async () => {}, kill() {}, exited: streaming ? new Promise(() => {}) : Promise.resolve(0) };
    },
  };
}

test("mark unread holds the chat unread until it's read on purpose", async (t) => {
  memoryStorage(t);
  t.mock.method(globalThis, "setInterval", () => 0);
  const calls = [];
  let unread = 0;
  const store = createStore(INITIAL);
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
  const session = createSession(fakeHost(calls, () => unread), "/home/x", store, {
    owner: () => "acc",
    ready() {},
    poll() {},
    author() {},
  });
  t.after(() => session.stop());
  await settled();
  assert.equal(store.get().phase, "ready");
  store.set({ messages: { [GROUP]: messages } });

  session.markUnread(GROUP, "m1");
  assert.deepEqual(store.get().held, { [GROUP]: { from: "m1", count: 2 } });
  assert.equal(store.get().chats[0].unread, 2);
  assert.deepEqual(readHeld("marmot.chats:unread:/home/x"), store.get().held);

  // On-screen reads (new messages, returning to the window) leave it unread.
  calls.length = 0;
  await session.markRead(GROUP);
  assert.ok(!calls.some((call) => call.startsWith("chats mark-read")));
  unread = 1;
  await session.refresh();
  assert.equal(store.get().chats[0].unread, 3);

  await session.markRead(GROUP, true);
  assert.ok(calls.includes(`chats mark-read ${GROUP}`));
  assert.deepEqual(store.get().held, {});
  assert.equal(store.get().chats[0].unread, 0);
  await settled();
});
