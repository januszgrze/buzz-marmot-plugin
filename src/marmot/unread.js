// Chats marked unread on this device. wn's read marker only moves forward, so
// a chat marked unread from a message keeps a count of its own on top of wn's.

/** Others' messages from `from` on, at least 1 so the chat shows unread. */
export function heldCount(messages, from) {
  const index = messages.findIndex((message) => message.id === from);
  if (index < 0) return 0;
  return Math.max(1, messages.slice(index).filter((message) => !message.own).length);
}

/** `chats` with each held chat's count added to wn's unread. */
export const withHeld = (chats, held) =>
  chats.map((chat) => (held[chat.id] ? { ...chat, unread: chat.unread + held[chat.id].count } : chat));

/** Whether `id` is at or after the message a chat was marked unread from. */
export function unreadFrom(messages, mark, id) {
  if (!mark) return false;
  const from = messages.findIndex((message) => message.id === mark.from);
  const at = messages.findIndex((message) => message.id === id);
  return from >= 0 && at >= from;
}

export function readHeld(key) {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(key) ?? "{}");
    return Object.fromEntries(
      Object.entries(saved ?? {}).filter(
        ([, mark]) => typeof mark?.from === "string" && Number.isInteger(mark.count) && mark.count > 0,
      ),
    );
  } catch {
    return {};
  }
}

export function saveHeld(key, held) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(held));
  } catch {}
}
