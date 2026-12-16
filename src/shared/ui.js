// Presentation helpers in Buzz's markup and tokens: icons, avatars, buttons, styles.
import { errorText } from "../marmot/envelope.js";
import { notify } from "./clipboard.js";
import { MARMOT_RELAYS } from "./constants.js";

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createUi(env) {
  const { React, h, ui, kit, restartIdentity } = env;

  // ---- presentation: Buzz markup and tokens ---------------------------------

  function Svg({ size = "1em", strokeWidth = 2, children, style }) {
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true,
        style: { flex: "none", ...style },
      },
      children,
    );
  }
  const LockIcon = ({ size, style }) =>
    h(
      Svg,
      { size, style },
      h("rect", { x: 4, y: 11, width: 16, height: 10, rx: 2 }),
      h("path", { d: "M8 11V7a4 4 0 0 1 8 0v4" }),
    );
  // The sidebar header's "+" and "…": Buzz's Tabler glyphs at its 15px / 2.5.
  const PlusIcon = () =>
    h(Svg, { size: 15, strokeWidth: 2.5 }, h("path", { d: "M12 5l0 14M5 12l14 0" }));
  const DotsIcon = () =>
    h(
      Svg,
      { size: 15, strokeWidth: 2.5 },
      h("path", { d: "M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" }),
    );
  const ChatIcon = () =>
    h(
      Svg,
      { size: "1.5rem" },
      h("path", {
        d: "M4 19.5 5.3 15A8 8 0 1 1 9 18.7z",
      }),
    );

  /** Buzz's Avatar markup (`.buzz-avatar`), for hosts without `ui.Avatar`. */
  function FallbackAvatar({ name, src, size }) {
    const [loaded, setLoaded] = React.useState(null);
    const initial = Array.from((name ?? "").trim())[0]?.toUpperCase() || "?";
    return h(
      "span",
      { className: "buzz-avatar-status", "data-size": size, "data-shape": "circle" },
      h(
        "span",
        {
          "data-buzz-ui": "",
          className: "buzz-avatar",
          "data-size": size,
          "data-avatar-shape": "circle",
          "data-fallback-surface": "subtle",
          "aria-hidden": true,
        },
        src &&
          h("img", {
            key: src,
            src,
            alt: "",
            "data-loaded": loaded === src ? "true" : undefined,
            onLoad: () => setLoaded(src),
            onError: () => setLoaded(null),
          }),
        (!src || loaded !== src) &&
          h("span", { "aria-hidden": true, "data-avatar-fallback": "" }, initial),
      ),
    );
  }

  /** Buzz's Avatar; a name beside it already names the person. */
  function Avatar({ name, src, size = "default" }) {
    const Host = kit()?.Avatar;
    if (Host) return h(Host, { src, alt: "", fallback: name || "?", size });
    return h(FallbackAvatar, { name, src, size });
  }

  /** Buzz's small AvatarStack, as a conversation header shows its members. */
  function AvatarStack({ people }) {
    const Host = kit()?.AvatarStack;
    if (Host)
      return h(
        "span",
        { "aria-hidden": true, style: { display: "inline-flex" } },
        h(Host, {
          items: people.map((person) => ({ id: person.id, name: person.name, src: person.src })),
          size: "small",
          max: 3,
        }),
      );
    return h(
      "span",
      {
        className: "text-caption",
        "aria-hidden": true,
        style: {
          display: "inline-flex",
          alignItems: "center",
          flexShrink: 0,
          whiteSpace: "nowrap",
          isolation: "isolate",
          paddingInlineEnd: "var(--space-1)",
        },
      },
      people.slice(0, 3).map((person, index) =>
        h(
          "span",
          {
            key: person.id,
            title: person.name,
            style: {
              position: "relative",
              zIndex: index + 1,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              width: "1.5rem",
              height: "1.5rem",
              padding: "1.5px",
              marginInlineEnd: "calc(-1 * var(--space-1))",
              overflow: "hidden",
              borderRadius: "var(--radius-pill)",
              background: "var(--surface-panel)",
            },
          },
          h(FallbackAvatar, { name: person.name, src: person.src, size: "fill" }),
        ),
      ),
    );
  }

  /** Buzz's EmptyState. */
  function EmptyState({ title, description, action }) {
    const Host = kit()?.EmptyState;
    if (Host) return h(Host, { title, description, icon: h(ChatIcon), action });
    return h(
      "div",
      { "data-buzz-ui": "", className: "buzz-empty-state" },
      h(
        "div",
        { className: "buzz-empty-state-content" },
        h("span", { className: "buzz-empty-state-icon", "aria-hidden": true }, h(ChatIcon)),
        h(
          "div",
          { className: "buzz-empty-state-copy" },
          h("h3", { className: "buzz-empty-state-title" }, title),
          description &&
            h("p", { className: "buzz-empty-state-description" }, description),
          action,
        ),
      ),
    );
  }

  /** A pending line: Buzz's LoadingRegion, else a status paragraph. */
  function Loading({ label, style }) {
    const Host = kit()?.LoadingRegion;
    if (Host)
      return h("div", { style }, h(Host, { pending: true, label, statusVisibility: "visible" }));
    return h("p", { role: "status", className: "text-body-sm", style: { ...subtle, ...style } }, label);
  }

  /** Buzz's Badge, else a quiet caption. */
  function Badge({ children, tone }) {
    const Host = kit()?.Badge;
    if (Host) return h(Host, { tone }, children);
    return h("span", { className: "text-caption", style: subtle }, children);
  }

  /** Buzz's CountBadge, or nothing on hosts without it. */
  function CountBadge({ count, label }) {
    const Host = kit()?.CountBadge;
    return Host && count > 0 ? h(Host, { count, label }) : null;
  }

  /** Buzz's IconButton, else the host Button with the icon as its content. */
  function IconButton({ icon, label, onClick, ...rest }) {
    const Host = kit()?.IconButton;
    if (Host) return h(Host, { icon, "aria-label": label, title: label, onClick, variant: "ghost", size: "sm", ...rest });
    return h(Button, { variant: "ghost", "aria-label": label, title: label, onClick, children: icon, ...rest });
  }

  /** The host Button as a header IconButton draws it: older hosts don't offer
   * IconButton, so its data-icon-* attributes are set on the button. */
  const toolbarLook = (button) => {
    button?.setAttribute("data-icon-variant", "ghost");
    button?.setAttribute("data-icon-size", "toolbar");
    button?.setAttribute("data-icon-shape", "control");
  };

  const toast = (message, tone = "success") => notify(kit(), message, tone);

  function Button({ variant = "subtle", loading, ...props }) {
    const Host = kit()?.Button;
    if (Host) return h(Host, { variant, size: "sm", loading, ...props });
    return h("button", { type: "button", ...props });
  }

  const subtle = { color: "var(--text-subtle)" };
  const danger = { color: "var(--text-danger)" };
  const warning = { color: "var(--text-warning)" };
  // NewMessage.module.css `.page`, `.blank` and `.feedback`.
  const pageStyle = {
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    height: "100%",
  };
  const feedbackStyle = { ...subtle, paddingInline: "var(--space-6)" };
  // Channels.module.css `.root`: the frame every Buzz conversation sits in.
  const rootStyle = {
    height: "100%",
    minHeight: 0,
    containerType: "inline-size",
    color: "var(--text-standard)",
    fontSize: "var(--text-body-sm)",
    lineHeight: "var(--text-body-sm--line-height)",
    letterSpacing: "var(--text-body-sm--letter-spacing)",
  };
  const columnStyle = {
    height: "100%",
    minWidth: 0,
    minHeight: 0,
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
  };

  function Status({ state }) {
    if (state.phase === "failed")
      return h(
        "div",
        { style: { padding: "var(--space-6)" } },
        h(EmptyState, {
          title: "Encrypted chats are not available",
          description: h(
            React.Fragment,
            null,
            h("span", { style: { ...danger, display: "block" } }, errorText(state.error)),
            h(
              "span",
              { style: { display: "block" } },
              "Check that `wn` and `wnd` are on Buzz's search path (~/.local/bin, Homebrew, or your login shell PATH) and that a Marmot relay is reachable: ",
              MARMOT_RELAYS.join(", "),
              ".",
            ),
            state.home && h("span", { style: { display: "block" } }, `Home: ${state.home}`),
          ),
          action: h(Button, { variant: "prominent", onClick: () => restartIdentity() }, "Try again"),
        }),
      );
    return h(Loading, { label: state.step || "Loading…", style: { padding: "var(--space-8) var(--space-4)" } });
  }
  return { Svg, LockIcon, PlusIcon, DotsIcon, ChatIcon, Avatar, AvatarStack, EmptyState, Loading, Badge, CountBadge, IconButton, toolbarLook, toast, Button, subtle, danger, warning, pageStyle, feedbackStyle, rootStyle, columnStyle, Status };
}
