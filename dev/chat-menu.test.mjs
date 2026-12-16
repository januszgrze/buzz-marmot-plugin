// Unit tests for the conversation header's chat menu: its items on hosts with
// and without Buzz's `ui.Menu`, Mark as unread sharing the message menu's mark,
// the device state behind Close conversation and Copy link, and bringing hidden
// chats back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { kitItems, menuEntries, readStateItem, tidy } from "../src/conversation/menu-items.js";
import { chatRow, hiddenRow, hiddenSince, isClosed, isHiddenChat, reconcileHidden, resurfaces } from "../src/marmot/rows.js";
import { heldCount, unreadFrom, withHeld } from "../src/marmot/unread.js";
import { chatLink } from "../src/shared/hooks.js";
import { createPrefs } from "../src/shared/prefs.js";
import { createStore } from "../src/shared/store.js";
import { createAlerts } from "../src/surfaces/alerts.js";
import { createEntries } from "../src/surfaces/entries.js";
import { hiddenEntries } from "../src/sidebar/section.js";

const GROUP = "ab".repeat(16);
const noop = () => {};
const items = [
  { kind: "separator" },
  { label: "View chat details", icon: "info", onSelect: noop },
  false,
  { kind: "separator" },
  { kind: "separator" },
  {
    kind: "submenu",
    label: "Mute",
    icon: "bellOff",
    items: [
      { label: "For 1 hour", onSelect: noop },
      { label: "Until I turn it back on", onSelect: noop },
    ],
  },
  { label: "Leave chat…", icon: "logout", tone: "destructive", onSelect: noop },
  { kind: "separator" },
];

test("tidy drops falsy items and stray separators", () => {
  assert.deepEqual(
    tidy(items).map((item) => item.label ?? item.kind),
    ["View chat details", "separator", "Mute", "Leave chat…"],
  );
});

test("kitItems strips icons and keeps kinds only where the host takes them", () => {
  const kinds = kitItems(items, true);
  assert.ok(kinds.every((item) => !("icon" in item)));
  assert.deepEqual(kinds[2], {
    kind: "submenu",
    label: "Mute",
    items: [
      { label: "For 1 hour", onSelect: noop },
      { label: "Until I turn it back on", onSelect: noop },
    ],
  });
  const plain = kitItems(items, false);
  assert.deepEqual(
    plain.map((item) => item.label),
    ["View chat details", "Mute", "Leave chat…"],
  );
  assert.ok(plain.every((item) => !item.kind));
  assert.equal(plain[1].onSelect, items[5].items[1].onSelect);
});

test("menuEntries feeds openMenu, in Buzz's danger tone", () => {
  const entries = menuEntries(items);
  assert.deepEqual(entries[0], { kind: "item", label: "View chat details", icon: "info", disabled: undefined, tone: undefined, run: noop });
  assert.deepEqual(entries[2], {
    kind: "submenu",
    label: "Mute",
    icon: "bellOff",
    items: [
      { label: "For 1 hour", run: noop },
      { label: "Until I turn it back on", run: noop },
    ],
  });
  assert.equal(entries[3].tone, "danger");
});

test("the header's Mark as unread is the message menu's mark, from the chat's latest message", () => {
  const calls = [];
  const session = () => ({
    markUnread: (...args) => calls.push(["markUnread", ...args]),
    markRead: (...args) => calls.push(["markRead", ...args]),
  });
  const unread = readStateItem({ id: GROUP, unread: 0 }, "m2", session);
  assert.equal(unread.label, "Mark as unread");
  assert.equal(unread.disabled, false);
  unread.onSelect();
  // What the session then holds: the chat shows unread, and so does the
  // latest message's own "…" menu.
  const messages = [{ id: "m1", own: false }, { id: "m2", own: true }];
  const held = { [GROUP]: { from: "m2", count: heldCount(messages, "m2") } };
  const [marked] = withHeld([{ id: GROUP, unread: 0 }], held);
  assert.equal(unreadFrom(messages, held[GROUP], "m2"), true);
  const read = readStateItem(marked, "m2", session);
  assert.equal(read.label, "Mark as read");
  read.onSelect();
  assert.deepEqual(calls, [
    ["markUnread", GROUP, "m2"],
    ["markRead", GROUP, true],
  ]);
  assert.equal(readStateItem({ id: GROUP, unread: 0 }, undefined, session).disabled, true);
});

test("a closed chat comes back with its next activity", () => {
  assert.equal(isClosed({ id: GROUP, at: 10 }, {}), false);
  assert.equal(isClosed({ id: GROUP, at: 10 }, { [GROUP]: 10 }), true);
  assert.equal(isClosed({ id: GROUP, at: 11 }, { [GROUP]: 10 }), false);
});

test("chatLink is a buzz://plugin link to the chat's page route", () => {
  const href = chatLink(GROUP);
  assert.match(href, /^buzz:\/\/plugin\/\?/);
  const url = new URL(href);
  assert.equal(url.hostname, "plugin");
  assert.equal(url.pathname, "/");
  assert.deepEqual(Object.fromEntries(url.searchParams), { id: "marmot.chats", page: "chats", "route.chat": GROUP });
});

test("closed chats persist on this device", (t) => {
  const saved = new Map();
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
  });
  t.after(() => (before ? Object.defineProperty(globalThis, "localStorage", before) : delete globalThis.localStorage));
  const first = createPrefs({});
  first.setClosed(GROUP, 42);
  const again = createPrefs({});
  assert.deepEqual(again.prefs.get().closed, { [GROUP]: 42 });
  again.setClosed(GROUP, null);
  assert.deepEqual(createPrefs({}).prefs.get(), { ...again.prefs.get(), closed: {} });
});

test("marking a chat unread raises no new-message alert", () => {
  const submitted = [];
  const store = createStore({ phase: "ready", chats: [{ id: GROUP, unread: 0, at: 1 }], invites: [] });
  const env = {
    ctx: {
      reflect: { get: () => ({ register: () => ({ submit: async (alert) => submitted.push(alert) }) }) },
      effect: (start) => start(),
    },
    store,
    isMuted: () => false,
    pageTarget: (params) => params,
    allEntries: (state) =>
      state.chats.map((chat) => ({ id: chat.id, chat, title: "Chat", unread: chat.unread })),
  };
  createAlerts(env);
  store.set({ chats: [{ id: GROUP, unread: 0, at: 1 }] });
  const held = { [GROUP]: { from: "m1", count: 1 } };
  store.set({ chats: withHeld([{ id: GROUP, unread: 0, at: 1 }], held) });
  assert.equal(submitted.length, 0);
  store.set({ chats: withHeld([{ id: GROUP, unread: 1, at: 2 }], held) });
  assert.equal(submitted.length, 1);
});

const ME = "a1".repeat(32);
const PEER = "b1".repeat(32);
const archivedRow = (patch = {}) => ({
  group_id: GROUP,
  profile: { name: "Planning" },
  archived: true,
  self_membership: "member",
  pending_confirmation: false,
  leave_requested_at_ms: null,
  disbanded: false,
  unrecoverable: false,
  unread_count: 3,
  activity_sort_at: 9,
  last_message: { message_id_hex: "m1", sender: PEER, kind: 9 },
  ...patch,
});

test("only chats this account hid and still belongs to count as hidden", () => {
  assert.equal(isHiddenChat(archivedRow()), true);
  assert.equal(isHiddenChat(archivedRow({ archived: false })), false);
  assert.equal(isHiddenChat(archivedRow({ self_membership: "left" })), false);
  assert.equal(isHiddenChat(archivedRow({ self_membership: "removed" })), false);
  assert.equal(isHiddenChat(archivedRow({ pending_confirmation: true })), false);
  assert.equal(isHiddenChat(archivedRow({ leave_requested_at_ms: 1 })), false);
  assert.equal(isHiddenChat(archivedRow({ disbanded: true })), false);
});

test("a hidden chat's row counts no unread", () => {
  const row = hiddenRow(chatRow(archivedRow()));
  assert.equal(row.name, "Planning");
  assert.equal(row.unread, 0);
  assert.equal(row.hidden, true);
});

test("Hidden conversations lists hidden chats by name and opens the one picked", () => {
  assert.deepEqual(hiddenEntries([], noop), []);
  const opened = [];
  const [entry] = hiddenEntries(
    [
      { id: "b", title: "Zebra" },
      { id: "a", title: "Apple" },
    ],
    (id) => opened.push(id),
  );
  assert.equal(entry.kind, "submenu");
  assert.equal(entry.label, "Hidden conversations");
  assert.deepEqual(entry.items.map((item) => item.label), ["Apple", "Zebra"]);
  entry.items[1].run();
  assert.deepEqual(opened, ["b"]);
});

test("search lists hidden chats, which stay quiet and uncounted while hidden", () => {
  // Marked unread before it was hidden: still no count while hidden.
  const store = createStore({ phase: "ready", chats: [], invites: [], hidden: [], held: { [GROUP]: { from: "m1", count: 2 } }, members: {}, directory: {} });
  const prefs = createStore({ untagged: true });
  const env = {
    ctx: { relay: { subscribe: () => noop } },
    store,
    prefs,
    mutedChats: createStore({ map: {} }),
    isMuted: () => false,
    relaySession: () => null,
    emptyProfiles: new Map(),
    activeCommunity: () => null,
    inView: () => true,
    buzzOf: (_, member) => member,
    personName: (_, key) => key,
    chatTitle: (_, chat) => chat.name,
    avatarSrc: () => undefined,
  };
  Object.assign(env, createEntries(env));
  const submitted = [];
  createAlerts({
    ...env,
    ctx: {
      reflect: { get: () => ({ register: () => ({ submit: async (alert) => submitted.push(alert) }) }) },
      effect: (start) => start(),
    },
    pageTarget: (params) => params,
  });
  store.set({ chats: [{ id: "c".repeat(32), name: "Open", unread: 0, at: 1 }] });
  store.set({ hidden: [hiddenRow(chatRow(archivedRow()))] });
  const [hidden] = env.entries().filter((item) => item.hidden);
  assert.equal(hidden.id, GROUP);
  assert.equal(hidden.unread, 0);
  assert.equal(env.unreadCount(), 0);
  store.set({ hidden: [hiddenRow(chatRow(archivedRow({ unread_count: 7, activity_sort_at: 10 })))] });
  assert.equal(submitted.length, 0);
});

test("a message from someone else since hiding brings a chat back; older ones and my own don't", () => {
  const since = { lastId: "m1", unread: 3 };
  const row = (patch) => chatRow(archivedRow(patch));
  assert.equal(resurfaces(row(), undefined, ME), false);
  assert.equal(resurfaces(row(), since, ME), false);
  assert.equal(resurfaces(row({ last_message: { message_id_hex: "m2", sender: PEER, kind: 9 } }), since, ME), true);
  assert.equal(resurfaces(row({ last_message: { message_id_hex: "m2", sender: ME, kind: 9 } }), since, ME), false);
  // Someone else wrote, then I replied from another device.
  assert.equal(resurfaces(row({ unread_count: 4, last_message: { message_id_hex: "m3", sender: ME, kind: 9 } }), since, ME), true);
});

test("hiding a chat marked unread keeps wn's own count as its baseline", () => {
  const row = chatRow(archivedRow({ archived: false, unread_count: 3 }));
  const [marked] = withHeld([row], { [GROUP]: { from: "m1", count: 2 } });
  assert.deepEqual(hiddenSince(marked, { from: "m1", count: 2 }), { lastId: "m1", unread: 3 });
  assert.deepEqual(hiddenSince(row), { lastId: "m1", unread: 3 });
});

test("reconcileHidden keeps what each chat had when hidden and names the ones to bring back", () => {
  const first = reconcileHidden([archivedRow()], {}, ME);
  assert.deepEqual(first.since, { [GROUP]: { lastId: "m1", unread: 3 } });
  assert.deepEqual(first.back, []);
  assert.equal(first.rows[0].hidden, true);
  assert.equal(first.rows[0].unread, 0);
  const newer = archivedRow({ unread_count: 4, last_message: { message_id_hex: "m2", sender: PEER, kind: 9 } });
  const later = reconcileHidden([newer], first.since, ME);
  assert.deepEqual(later.back, [GROUP]);
  assert.deepEqual(later.since, first.since);
  // Gone from wn's archive (unhidden): its baseline goes too.
  assert.deepEqual(reconcileHidden([], first.since, ME).since, {});
});

test("chats I left or declined never come back, whatever arrives", () => {
  const since = { [GROUP]: { lastId: "m1", unread: 3 } };
  const newer = { unread_count: 9, last_message: { message_id_hex: "m9", sender: PEER, kind: 9 } };
  for (const gone of [{ self_membership: "left" }, { leave_requested_at_ms: 1 }, { pending_confirmation: true }]) {
    const { rows, back } = reconcileHidden([archivedRow({ ...newer, ...gone })], since, ME);
    assert.deepEqual(rows, []);
    assert.deepEqual(back, []);
  }
});

test("a chat that comes back with new messages notifies as usual", () => {
  const submitted = [];
  const store = createStore({ phase: "ready", chats: [], invites: [], hidden: [hiddenRow(chatRow(archivedRow()))] });
  createAlerts({
    ctx: {
      reflect: { get: () => ({ register: () => ({ submit: async (alert) => submitted.push(alert) }) }) },
      effect: (start) => start(),
    },
    store,
    isMuted: () => false,
    pageTarget: (params) => params,
    allEntries: (state) => [
      ...state.chats.map((chat) => ({ id: chat.id, chat, title: "Chat", unread: chat.unread })),
      ...state.hidden.map((chat) => ({ id: chat.id, chat, title: "Chat", hidden: true, unread: 0 })),
    ],
  });
  store.set({ hidden: [hiddenRow(chatRow(archivedRow()))] });
  store.set({ hidden: [], chats: [chatRow(archivedRow({ archived: false, unread_count: 4 }))] });
  assert.equal(submitted.length, 1);
});
