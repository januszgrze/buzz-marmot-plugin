// Preferences remembered on this device.
import { createStore } from "./store.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createPrefs(env) {

  const PREFS_KEY = "marmot.chats:sidebar";
  const readPrefs = () => {
    try {
      const saved = JSON.parse(globalThis.localStorage?.getItem(PREFS_KEY) ?? "{}");
      return {
        filter: saved.filter === "unreads" ? "unreads" : "all",
        sort: saved.sort === "alpha" ? "alpha" : "recent",
        untagged: saved.untagged === true,
        // The Buzz identities (hex pubkeys) on this device that let their agents in.
        agentsOwners: Array.isArray(saved.agentsOwners) ? saved.agentsOwners.filter((key) => typeof key === "string") : [],
        // Per Buzz identity: which Marmot account in its wn home is its own,
        // the account of each of its agents (agent Buzz pubkey -> { id, npub }),
        // and what each of its hidden chats had when hidden.
        accounts: saved.accounts && typeof saved.accounts === "object" ? saved.accounts : {},
        // Chats closed here: group id -> the activity time they were closed at.
        closed: saved.closed && typeof saved.closed === "object" ? saved.closed : {},
        // Chats marked unread here, until they are next read.
        unreadMarks: Array.isArray(saved.unreadMarks) ? saved.unreadMarks.filter((id) => typeof id === "string") : [],
      };
    } catch {
      return { filter: "all", sort: "recent", untagged: false, agentsOwners: [], accounts: {}, closed: {}, unreadMarks: [] };
    }
  };
  const prefs = createStore(readPrefs());
  const setPref = (patch) => {
    prefs.set(patch);
    try {
      globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(prefs.get()));
    } catch {}
  };
  const agentsAllowed = (owner) => Boolean(owner) && prefs.get().agentsOwners.includes(owner);
  const setAgentsAllowed = (owner, allowed) => {
    if (!owner) return;
    const others = prefs.get().agentsOwners.filter((key) => key !== owner);
    setPref({ agentsOwners: allowed ? [...others, owner] : others });
  };
  const accountsOf = (owner) => prefs.get().accounts[owner] ?? {};
  const setAccounts = (owner, patch) => {
    if (owner) setPref({ accounts: { ...prefs.get().accounts, [owner]: { ...accountsOf(owner), ...patch } } });
  };
  const setUnreadMark = (id, on) => {
    const marks = prefs.get().unreadMarks;
    if (marks.includes(id) === on) return;
    setPref({ unreadMarks: on ? [...marks, id] : marks.filter((mark) => mark !== id) });
  };
  /** Closes chat `id` as of activity time `at`; `null` reopens it. */
  const setClosed = (id, at) => {
    const { [id]: was, ...rest } = prefs.get().closed;
    if (at === null && was === undefined) return;
    setPref({ closed: at === null ? rest : { ...rest, [id]: at } });
  };
  // Chats muted on this device: group id -> until (ms), or 0 for always.
  // wn keeps its own copy; this one lets the plugin's alerts stay quiet.
  const MUTED_KEY = "marmot.chats:muted";
  const mutedChats = createStore({
    map: (() => {
      try {
        const saved = JSON.parse(globalThis.localStorage?.getItem(MUTED_KEY) ?? "{}");
        return saved && typeof saved === "object" ? saved : {};
      } catch {
        return {};
      }
    })(),
  });
  const isMuted = (id) => {
    const until = mutedChats.get().map[id];
    return until === 0 || (typeof until === "number" && until > Date.now());
  };
  const setMuted = (id, until) => {
    const next = { ...mutedChats.get().map };
    if (until === null) delete next[id];
    else next[id] = until;
    mutedChats.set({ map: next });
    try {
      globalThis.localStorage?.setItem(MUTED_KEY, JSON.stringify(next));
    } catch {}
  };
  return { PREFS_KEY, readPrefs, prefs, setPref, agentsAllowed, setAgentsAllowed, accountsOf, setAccounts, setUnreadMark, setClosed, mutedChats, isMuted, setMuted };
}
