// Buzz surfaces beyond the page: search, the quick view, the Dock count, OS
// notifications, the account menu, and the conversation header's chat menu.
import { COMMUNITY_A, COMMUNITY_B, log, sleep } from "./config.mjs";
import { navigate, openRow, rows, surfaces, switchCommunity, toasts } from "./buzz.mjs";
import { byText, click, setInput, waitFor } from "./assert.mjs";
import { peer } from "./wn.mjs";

const chatMenu = () => document.querySelector("header .panel-header-actions button[aria-label$=' options']");
const menuItem = (label) =>
  [...document.querySelectorAll("[role=menu] [role=menuitem]")].find((el) => el.textContent === label);
async function choose(label) {
  click(await waitFor("the chat menu", chatMenu, 10_000));
  const item = await waitFor(`the ${label} item`, () => menuItem(label), 5_000);
  click(item);
}
// The page closes the chat in an effect, so give it a moment before the peer
// writes; otherwise the message lands in a chat still marked open.
async function leaveChat() {
  navigate({ new: true });
  await sleep(500);
}
const alertsFor = (group) => surfaces.notifications.filter((n) => n.target.route?.params?.chat === group);

/** Checks the surfaces against the accepted chat `peerGroup`. */
export async function checkSurfaces(peerGroup) {
  const [search] = surfaces.searches;
  const found = await search.search({ query: "peer", scope: { kind: "community" }, limit: 5, signal: new AbortController().signal });
  const hit = found.items.find((item) => item.id === peerGroup);
  if (!hit || hit.target.route?.params?.chat !== peerGroup || hit.target.scope?.kind !== "community")
    throw new Error(`search for "peer": ${JSON.stringify(found.items)}`);
  if (!surfaces.quickViews.length || !surfaces.shortcuts.some((s) => s.id === "jump-to-chat"))
    throw new Error("no quick view and shortcut to jump to a chat");
  if (!surfaces.accountActions.some((a) => a.id === "marmot-id")) throw new Error("no Marmot ID account action");
  if (surfaces.notices.length) throw new Error(`a setup notice while chats work: ${surfaces.notices[0].title}`);
  log("search finds the chat; quick view, shortcut and account action registered");

  // A message to a chat that isn't open: an OS notification and the Dock count.
  await leaveChat();
  const [dock] = surfaces.dockBadges;
  const before = alertsFor(peerGroup).length;
  peer("messages", "send", "--group", peerGroup, "secret words for the notification");
  const alert = await waitFor("an OS notification", () => alertsFor(peerGroup)[before], 60_000);
  if (/secret words/.test(`${alert.title} ${alert.body}`)) throw new Error("the notification shows message text");
  await waitFor("the Dock count", () => dock.count(() => true) > 0, 10_000);
  if (dock.count(() => false) !== 0) throw new Error("the Dock count ignores Buzz's notification settings");
  log("notification:", alert.title, "|", alert.body, "| Dock count", dock.count(() => true));

  // The same from another community: it still notifies, naming the chat's community.
  switchCommunity(COMMUNITY_B);
  const away = alertsFor(peerGroup).length;
  peer("messages", "send", "--group", peerGroup, "words while in another community");
  const far = await waitFor("an OS notification from another community", () => alertsFor(peerGroup)[away], 60_000);
  if (!far.title.includes("community-a.test")) throw new Error(`the notification doesn't name its community: ${far.title}`);
  if (dock.count(() => true) !== 0) throw new Error("the Dock count includes another community's chat");
  switchCommunity(COMMUNITY_A);
  log("notification from another community:", far.title);

  // The header's chat menu: rename as a non-admin, then mute (which silences notifications).
  openRow(peerGroup);
  await choose("Rename…");
  const input = await waitFor("the rename field", () => document.querySelector("[role=dialog] input"), 5_000);
  setInput(input, "Renamed from Buzz");
  document.querySelector("[role=dialog] form").requestSubmit();
  // The peer made the chat, so only the peer is an admin.
  await waitFor("the admin-only rename error", () => document.querySelector("[role=dialog]")?.textContent.includes("Only the chat's admins can rename it."), 60_000);
  click(byText("[role=dialog] button", "Cancel"));
  await waitFor("the rename dialog to close", () => !document.querySelector("[role=dialog]"), 5_000);
  log("rename from the header menu: a member who isn't an admin is told why");

  await choose("Until I turn it back on");
  await waitFor("the mute toast", () => toasts.some((t) => /^Muted/.test(t.message)), 30_000);
  await leaveChat();
  const muted = alertsFor(peerGroup).length;
  const quiet = dock.count(() => true);
  peer("messages", "send", "--group", peerGroup, "while muted");
  await waitFor("the muted message to arrive", () => rows().find((row) => row.id === peerGroup)?.icon?.props?.unread, 60_000);
  await sleep(1_000);
  if (alertsFor(peerGroup).length !== muted) throw new Error("a muted chat still notified");
  if (dock.count(() => true) !== quiet) throw new Error("a muted chat still counts on the Dock");
  openRow(peerGroup);
  await choose("Unmute notifications");
  await waitFor("the unmute toast", () => toasts.some((t) => /^Unmuted/.test(t.message)), 30_000);
  log("muted from the header menu: no notification, no Dock count; unmuted again");
  if (byText("button", "Leave")) throw new Error("a confirm dialog stayed open");
}
