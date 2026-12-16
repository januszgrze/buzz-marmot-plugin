// One wn session per signed-in Buzz identity, restarted when it changes.
import { homeFor } from "./home.js";
import { INITIAL, createSession } from "./session.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createIdentity(env) {
  const { ctx, store, viewer, resetBinding, ensureBinding, loadDirectory, boundAccount, accountsOf, setAccounts, setUnreadMark } = env;
  let session = null;
  let sessionHome = null;
  Object.defineProperty(env, "session", { get: () => session, enumerable: true });
  function syncIdentity() {
    const home = homeFor(viewer());
    void ensureBinding();
    // A reconnecting relay can briefly report no viewer; keep the session.
    if (!home || home === sessionHome) return;
    session?.stop();
    sessionHome = home;
    resetBinding();
    store.set({ ...INITIAL, selected: store.get().selected });
    const me = viewer();
    session = createSession(ctx.host, home, store, {
      owner: () => accountsOf(me).owner,
      agentAccounts: () => Object.values(accountsOf(me).agents ?? {}).map((found) => found.id),
      bound: () => boundAccount(me),
      account: (id) => setAccounts(me, { owner: id }),
      ready() {
        void ensureBinding();
        void loadDirectory();
      },
      poll() {
        void ensureBinding();
        void loadDirectory();
      },
      author(from) {
        if (from && !store.get().directory[from]) void loadDirectory();
      },
      read: (groupId) => setUnreadMark(groupId, false),
      // What each hidden chat had when hidden: group id -> { lastId, unread }.
      hidden: {
        get: () => accountsOf(me).hidden ?? {},
        set: (since) => setAccounts(me, { hidden: since }),
      },
    });
  }

  /** Starts this identity's session again, as "Try again" does. */
  function restartIdentity() {
    session?.stop();
    session = null;
    sessionHome = null;
    syncIdentity();
  }

  ctx.effect(() => {
    syncIdentity();
    const unsubscribe = ctx.relay.subscribe(syncIdentity);
    return () => {
      unsubscribe();
      session?.stop();
      session = null;
      sessionHome = null;
    };
  });
  return { syncIdentity, restartIdentity };
}
