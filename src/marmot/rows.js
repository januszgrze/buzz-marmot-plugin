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
    at: chat.activity_sort_at || 0,
    pending: !!chat.pending_confirmation,
  };
}

export function messageRow(message) {
  return {
    id: message.message_id,
    from: message.from,
    own: message.direction === "sent",
    text: message.plaintext ?? "",
    at: message.received_at || message.recorded_at || 0,
  };
}
