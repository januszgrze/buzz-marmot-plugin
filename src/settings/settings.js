// The Settings → Plugins card.
import { errorText } from "../marmot/envelope.js";
import { MARMOT_RELAYS } from "../shared/constants.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createSettings(env) {
  const { ctx, React, h, kit, viewer, prefs, agentsAllowed, setAgentsAllowed, useStore, useRelaySession, useProfiles, avatarSrc, copy, subtle, bindingText, abbreviated, MarmotIdCard, Avatar, IconButton, LockIcon, Svg, Loading } = env;

  const CopyIcon = () =>
    h(
      Svg,
      { size: 16 },
      h("rect", { x: 9, y: 9, width: 12, height: 12, rx: 2 }),
      h("path", { d: "M5 15V5a2 2 0 0 1 2-2h10" }),
    );

  const hasAgents = () => typeof ctx.reflect.get("agents")?.addTool === "function";
  const AGENTS_TITLE = "Let my agents use encrypted chats";
  const AGENTS_NOTE =
    "With this on, each of your agents on this device gets its own Marmot account, published so others can invite it. An agent can accept invitations to encrypted chats and read and send in the chats it joined, as itself. It never sees your own chats unless it is invited to them.";

  /** Buzz's settings rows: the key with Copy, its link, storage and relays. */
  function HostSettings({ state, profile, agents }) {
    const { SettingsGroup, PreferenceRow, Switch } = kit();
    const npub = state.account?.npub;
    return h(
      "div",
      { "data-testid": "marmot-id-card" },
      h(
        SettingsGroup,
        null,
        h(PreferenceRow, {
          title: "Marmot ID",
          subtitle: npub
            ? h("code", { className: "text-mono-sm", title: npub }, abbreviated(npub))
            : state.phase === "failed"
              ? errorText(state.error)
              : h(Loading, { label: state.step || "Starting…" }),
          icon: h(Avatar, { name: profile?.name || "Marmot", src: profile?.picture, size: "small" }),
          trailing:
            npub &&
            h(IconButton, {
              icon: h(CopyIcon),
              label: "Copy Marmot ID",
              onClick: () => void copy(npub, "Copied your Marmot ID").catch(() => {}),
            }),
        }),
        h(PreferenceRow, {
          title: "Linked to Buzz",
          subtitle: bindingText(state),
          icon: h(LockIcon, { size: 16 }),
          tone: state.binding === "failed" ? "danger" : "default",
        }),
        state.home && h(PreferenceRow, { title: "Stored in", subtitle: state.home }),
        h(PreferenceRow, { title: "Marmot relays", subtitle: MARMOT_RELAYS.join(", ") }),
        hasAgents() &&
          Switch &&
          h(PreferenceRow, {
            title: AGENTS_TITLE,
            subtitle: AGENTS_NOTE,
            trailing: h(Switch, {
              "aria-label": AGENTS_TITLE,
              checked: agents,
              onCheckedChange: (checked) => setAgentsAllowed(viewer(), checked),
            }),
          }),
      ),
    );
  }

  function MarmotSettings() {
    const state = useStore();
    const relay = useRelaySession();
    React.useSyncExternalStore(prefs.subscribe, prefs.get);
    const me = viewer();
    const agents = agentsAllowed(me);
    const profiles = useProfiles(relay, me ? [me] : []);
    const found = me ? profiles.get(me) : undefined;
    const profile = found && { ...found, picture: avatarSrc(relay, found.picture) };
    const host = kit();
    if (host?.SettingsGroup && host?.PreferenceRow) return h(HostSettings, { state, profile, agents });
    return h(
      "div",
      { className: "text-body-sm", style: { display: "grid", gap: "var(--space-2)" } },
      state.account
        ? h(MarmotIdCard, { state, profile })
        : h("p", { style: subtle }, state.phase === "failed" ? errorText(state.error) : state.step || "Starting…"),
      h("p", { style: subtle }, bindingText(state)),
      state.home && h("p", { style: subtle }, `Stored in ${state.home}`),
      h("p", { style: subtle }, `Marmot relays: ${MARMOT_RELAYS.join(", ")}`),
      hasAgents() &&
        h(
          "label",
          { style: { display: "flex", gap: "var(--space-2)", alignItems: "baseline", cursor: "pointer" } },
          h("input", {
            type: "checkbox",
            checked: agents,
            onChange: (event) => setAgentsAllowed(me, event.target.checked),
          }),
          h(
            "span",
            null,
            AGENTS_TITLE,
            h(
              "span",
              { style: { ...subtle, display: "block" } },
              AGENTS_NOTE,
            ),
          ),
        ),
    );
  }

  ctx.settingsCards?.register?.({
    id: "marmot",
    title: "Encrypted chats",
    group: "Plugins",
    component: MarmotSettings,
  });
  return { MarmotSettings };
}
