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
        // The Buzz identity (hex pubkey) that let its agents in, or "".
        agentsOwner: typeof saved.agentsOwner === "string" ? saved.agentsOwner : "",
      };
    } catch {
      return { filter: "all", sort: "recent", untagged: false, agentsOwner: "" };
    }
  };
  const prefs = createStore(readPrefs());
  const setPref = (patch) => {
    prefs.set(patch);
    try {
      globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(prefs.get()));
    } catch {}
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
  return { PREFS_KEY, readPrefs, prefs, setPref, mutedChats, isMuted, setMuted };
}
