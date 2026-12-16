// The account menu's Marmot ID entry, and a notice when chats can't start.
import { errorText } from "../marmot/envelope.js";
import { NEW_CHAT } from "../shared/constants.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createAccount(env) {
  const { ctx, React, h, kit, store, useStore, pageTarget, copy, bindingText, restartIdentity, Button, LockIcon, subtle } = env;

  /** Opened from the account menu: the full key and a Copy button. */
  function MarmotIdDialog({ open, onOpenChange }) {
    const state = useStore();
    const Dialog = kit()?.Dialog;
    const npub = state.account?.npub;
    const copyId = () => void copy(npub, "Copied your Marmot ID").catch(() => {});
    React.useEffect(() => {
      // Without a host Dialog, the entry just copies.
      if (open && !Dialog) {
        if (npub) copyId();
        onOpenChange(false);
      }
    }, [open, !!Dialog]);
    if (!open || !Dialog) return null;
    return h(
      Dialog,
      {
        open,
        onOpenChange,
        title: "Your Marmot ID",
        description: "People use this key to invite you to encrypted chats.",
        size: "compact",
        actions: h(
          React.Fragment,
          null,
          h(Button, { onClick: () => onOpenChange(false) }, "Close"),
          h(
            Button,
            {
              variant: "prominent",
              disabled: !npub,
              onClick: () => {
                copyId();
                onOpenChange(false);
              },
            },
            "Copy",
          ),
        ),
      },
      h(
        "div",
        { className: "text-body-sm", style: { display: "grid", gap: "var(--space-2)" } },
        h(
          "code",
          { className: "text-mono-sm", "data-testid": "marmot-id-full", style: { overflowWrap: "anywhere" } },
          npub ?? (state.phase === "failed" ? errorText(state.error) : state.step || "Starting…"),
        ),
        h("p", { style: { ...subtle, margin: 0 } }, bindingText(state)),
      ),
    );
  }

  const accountActions = ctx.reflect.get("accountActions");
  try {
    accountActions?.register?.({
      id: "marmot-id",
      title: "Marmot ID",
      icon: h(LockIcon, { size: 16 }),
      component: MarmotIdDialog,
    });
  } catch {}

  // One notice per failure: it goes when chats start, and comes back only
  // after a later failure.
  const notices = ctx.reflect.get("notices");
  if (notices?.show) {
    let shown = null;
    const watch = () => {
      const state = store.get();
      if (state.phase !== "failed") {
        if (state.phase === "ready") shown?.abort();
        if (state.phase === "ready") shown = null;
        return;
      }
      if (shown) return;
      shown = new AbortController();
      void notices
        .show(
          {
            title: "Encrypted chats couldn't start",
            description: `${errorText(state.error)} Encrypted chats need MDK's wn and wnd on Buzz's search path.`,
            actions: [
              { id: "retry", label: "Try again", prominent: true },
              { id: "open", label: "Show details" },
            ],
          },
          { signal: shown.signal },
        )
        .then((picked) => {
          if (picked === "retry") {
            shown = null;
            restartIdentity();
          } else if (picked === "open") void ctx.navigation.open(pageTarget(NEW_CHAT));
        })
        .catch(() => {});
    };
    ctx.effect(() => store.subscribe(watch));
  }
  return { MarmotIdDialog };
}
