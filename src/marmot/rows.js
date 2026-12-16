// wn chat and message records as the plugin's rows.
import { chatCommunity } from "../community/tag.js";
import { HEX_KEY } from "../shared/constants.js";

/** The Marmot account ids of a group's members other than `me`. wn marks
 * every account in this home `local`, the owner's agents too, so `local`
 * can't tell `me` from the others. */
export function otherMembers(members, me) {
  return (members ?? [])
    .map((member) => member.member_id)
    .filter((id) => id !== me && HEX_KEY.test(id ?? ""));
}

export function chatRow(chat) {
  return {
    id: chat.group_id,
    name: chat.profile?.name?.trim() || "Untitled chat",
    description: chat.profile?.description?.trim() || "",
    community: chatCommunity(chat.profile?.description),
    unread: chat.unread_count || 0,
    last: chat.last_message?.plaintext ?? "",
    lastId: chat.last_message?.message_id_hex ?? null,
    lastFrom: chat.last_message?.sender ?? null,
    at: chat.activity_sort_at || 0,
    pending: !!chat.pending_confirmation,
  };
}

/** A chat this account hid (`chats archive`) and still belongs to. Leaving
 * and declining archive too; those chats stay out. */
export const isHiddenChat = (chat) =>
  chat.archived === true &&
  (chat.self_membership ?? "member") === "member" &&
  !chat.pending_confirmation &&
  !chat.leave_requested_at_ms &&
  !chat.disbanded &&
  !chat.unrecoverable;

/** A hidden chat's row: it counts no unread, so it never notifies. */
export const hiddenRow = (row) => ({ ...row, unread: 0, hidden: true });

/** What a chat had when it was hidden, to tell newer messages by. */
export const hiddenSince = (row) => ({ lastId: row.lastId, unread: row.unread });

/** A message from someone else since `since` brings a hidden chat back, as a
 * new message resurfaces a hidden Buzz DM; the account's own, sent from
 * another device, does not. */
export const resurfaces = (row, since, me) =>
  !!since && (row.unread > since.unread || (row.lastId !== since.lastId && !!row.lastFrom && row.lastFrom !== me));

/** From wn's archived chats: the hidden rows, what each had when hidden
 * (kept, or taken now for one first seen hidden) and the ids a newer message
 * brings back. Left and declined chats are never among them. */
export function reconcileHidden(archived, seen, me) {
  const rows = archived.filter(isHiddenChat).map(chatRow);
  const since = Object.fromEntries(rows.map((row) => [row.id, seen[row.id] ?? hiddenSince(row)]));
  const back = rows.filter((row) => resurfaces(row, seen[row.id], me)).map((row) => row.id);
  return { rows: rows.map(hiddenRow), since, back };
}

/** wn's unread count, or 1 for a chat marked unread on this device: wn's read
 * marker only moves forward. */
export const shownUnread = (chat, marks) => chat.unread || (marks.includes(chat.id) ? 1 : 0);

/** Out of the sidebar until its next activity, as Buzz closes a DM. */
export const isClosed = (chat, closed) => typeof closed[chat.id] === "number" && chat.at <= closed[chat.id];

/** A wn message: a raw record (`messages list`/`subscribe`) or a timeline row
 * (`messages timeline list`), which adds the reply preview and reactions. */
export function messageRow(message) {
  const preview = message.reply_preview;
  return {
    id: message.message_id,
    from: message.from,
    own: message.direction === "sent",
    text: message.plaintext ?? "",
    at: message.received_at || message.timeline_at || message.recorded_at || 0,
    // A raw reply names its parent in a `q` tag, as wn sends it.
    replyTo: message.reply_to_message_id ?? tagged(message.tags, "q") ?? null,
    quote: preview?.message_id_hex
      ? { id: preview.message_id_hex, from: preview.sender, text: preview.plaintext ?? "" }
      : null,
    reactions: reactionRows(message.reactions),
  };
}

const tagged = (tags, name) =>
  Array.isArray(tags) ? tags.find((tag) => Array.isArray(tag) && tag[0] === name && tag[1])?.[1] : undefined;

/** `reactions` with `me` added to or taken from `emoji`'s senders. */
export function toggled(reactions, emoji, me, adding) {
  const next = reactions
    .map((r) => (r.emoji === emoji ? { ...r, senders: r.senders.filter((s) => s !== me) } : r))
    .filter((r) => r.senders.length);
  if (!adding) return next;
  const at = next.findIndex((r) => r.emoji === emoji);
  return at < 0
    ? [...next, { emoji, senders: [me] }]
    : next.map((r, index) => (index === at ? { ...r, senders: [...r.senders, me] } : r));
}

/** wn's reaction summary as `[{ emoji, senders }]`, in the order each emoji
 * was first used. */
export function reactionRows(summary) {
  const first = new Map();
  for (const each of summary?.user_reactions ?? [])
    if (!first.has(each.emoji) || each.reacted_at < first.get(each.emoji)) first.set(each.emoji, each.reacted_at);
  return Object.entries(summary?.by_emoji ?? {})
    .filter(([emoji, senders]) => emoji && Array.isArray(senders) && senders.length)
    .map(([emoji, senders]) => ({ emoji, senders: [...new Set(senders)] }))
    .sort((a, b) => (first.get(a.emoji) ?? Number.MAX_SAFE_INTEGER) - (first.get(b.emoji) ?? Number.MAX_SAFE_INTEGER));
}
