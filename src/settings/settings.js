// The Settings → Plugins card.
import { errorText } from "../marmot/envelope.js";
import { MARMOT_RELAYS } from "../shared/constants.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createSettings(env) {
  const { ctx, h, kit, viewer, useStore, useRelaySession, useProfiles, avatarSrc, copy, subtle, bindingText, abbreviated, MarmotIdCard, Avatar, IconButton, LockIcon, Svg, Loading } = env;

  const CopyIcon = () =>
    h(
      Svg,
      { size: 16 },
      h("rect", { x: 9, y: 9, width: 12, height: 12, rx: 2 }),
      h("path", { d: "M5 15V5a2 2 0 0 1 2-2h10" }),
    );

  /** Buzz's settings rows: the key with Copy, its link, storage and relays. */
  function HostSettings({ state, profile }) {
    const { SettingsGroup, PreferenceRow } = kit();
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
      ),
    );
  }

  function MarmotSettings() {
    const state = useStore();
    const relay = useRelaySession();
    const me = viewer();
    const profiles = useProfiles(relay, me ? [me] : []);
    const found = me ? profiles.get(me) : undefined;
    const profile = found && { ...found, picture: avatarSrc(relay, found.picture) };
    const host = kit();
    if (host?.SettingsGroup && host?.PreferenceRow) return h(HostSettings, { state, profile });
    return h(
      "div",
      { className: "text-body-sm", style: { display: "grid", gap: "var(--space-2)" } },
      state.account
        ? h(MarmotIdCard, { state, profile })
        : h("p", { style: subtle }, state.phase === "failed" ? errorText(state.error) : state.step || "Starting…"),
      h("p", { style: subtle }, bindingText(state)),
      state.home && h("p", { style: subtle }, `Stored in ${state.home}`),
      h("p", { style: subtle }, `Marmot relays: ${MARMOT_RELAYS.join(", ")}`),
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
