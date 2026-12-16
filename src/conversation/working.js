// "<Agent> is working" above the composer, as Buzz's TypingIndicator shows
// people typing: its `.typing[data-audience="humans"]` pill and dots.

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createWorking(env) {
  const { h } = env;

  /** Buzz's activity copy (TypingIndicator `workingText`). */
  const workingText = (names) =>
    names.length ? `${names.join(", ")}${names.length === 1 ? " is working" : " are working"}` : "";

  const still = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  // TypingDots' `typing-pulse`; the plugin can't add keyframes to Buzz's CSS.
  const pulses = [0, 1, 2].map((index) => (node) => {
    if (!node || still() || typeof node.animate !== "function") return;
    node.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], {
      duration: 1400,
      delay: index * 200,
      easing: "ease-in-out",
      iterations: Infinity,
    });
  });
  const dot = {
    width: "var(--space-1)",
    height: "var(--space-1)",
    borderRadius: "50%",
    background: "currentColor",
  };

  /** `names` at work, overlaid on the end of the timeline above the composer. */
  function Working({ names }) {
    const text = workingText(names);
    return h(
      "div",
      { style: { position: "relative", height: 0 } },
      // Mounted before the first change, so the change is announced.
      h("span", { className: "sr-only", role: "status", "aria-label": "Conversation activity" }, text),
      text &&
        h(
          "div",
          {
            "aria-hidden": true,
            "data-conversation-activity": "",
            style: {
              position: "absolute",
              insetBlockEnd: "var(--space-half)",
              insetInline: "var(--space-4)",
              inlineSize: "min(calc(100% - 2 * var(--space-4)), var(--buzz-message-width, 52rem))",
              marginInline: "auto",
              zIndex: 1,
              display: "flex",
              pointerEvents: "none",
              color: "var(--text-subtle)",
            },
          },
          h(
            "span",
            {
              className: "text-caption",
              style: {
                display: "flex",
                alignItems: "center",
                gap: "var(--space-2)",
                minWidth: 0,
                maxWidth: "50%",
                padding: "var(--space-1) var(--space-2)",
                background: "var(--surface-panel)",
                borderRadius: "var(--radius-control)",
              },
            },
            h(
              "span",
              { style: { display: "flex", flexShrink: 0, alignItems: "center", gap: "var(--space-half)" } },
              pulses.map((ref, index) => h("span", { key: index, ref, style: dot })),
            ),
            h(
              "span",
              { style: { minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" } },
              text,
            ),
          ),
        ),
    );
  }
  return { Working, workingText };
}
