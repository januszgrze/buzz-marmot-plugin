// Reactions and replies in encrypted chats, sent and read through wn (kind 7
// reactions with an `e` tag, kind 9 replies with a `q` tag), never the Buzz
// relay. Drawn in Buzz's markup: its reaction chips and composer reply bar.
import { openPicker } from "./emoji-picker.js";

// Buzz's Tabler mood-plus, message-2 (Reply), arrow-back-up and x.
const GLYPHS = {
  react: ["M20.985 12.528a9 9 0 1 0 -8.45 8.456", "M16 19h6", "M19 16v6", "M9 10h.01", "M15 10h.01", "M9.5 15c.658 .64 1.56 1 2.5 1s1.842 -.36 2.5 -1"],
  reply: ["M8 9h8", "M8 13h6", "M9 18h-3a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-3l-3 3l-3 -3z"],
  quote: ["M9 14l-4 -4l4 -4", "M5 10h11a4 4 0 1 1 0 8h-1"],
  close: ["M18 6l-12 12", "M6 6l12 12"],
};

/** Who reacted, as Buzz names them: "You" first. */
export const reactors = (senders, me, name) =>
  [...senders].sort((a, b) => Number(b === me) - Number(a === me)).map((s) => (s === me ? "You" : name(s)));

/** Builds this feature on the plugin's shared `env` (see src/main.js). */
export function createReactions(env) {
  const { React, h, Svg, ToolButton, toast } = env;

  const drawn = (paths, size = "1em") => () => h(Svg, { size }, paths.map((d) => h("path", { key: d, d })));
  const ReactIcon = drawn(GLYPHS.react);
  const ReplyIcon = drawn(GLYPHS.reply);
  const QuoteIcon = drawn(GLYPHS.quote, 14);
  const CloseIcon = drawn(GLYPHS.close, 16);

  const toggle = (groupId, messageId, emoji) =>
    env.session?.toggleReaction(groupId, messageId, emoji).then((problem) => problem && toast(problem, "error"));

  /** Add reaction: opens the picker; `hold` keeps a plugin toolbar open meanwhile. */
  function ReactionButton({ groupId, messageId, hold, label = "Add reaction" }) {
    const ref = React.useRef(null);
    const close = React.useRef(null);
    React.useEffect(() => () => close.current?.(false), []);
    const open = () => {
      if (close.current) return close.current(true);
      hold?.(true);
      close.current = openPicker(ref.current, (emoji) => void toggle(groupId, messageId, emoji), () => {
        close.current = null;
        hold?.(false);
      });
    };
    return h(ToolButton, { label, icon: ReactIcon, buttonRef: ref, "aria-haspopup": "dialog", "aria-expanded": false, onClick: open });
  }

  const ReplyButton = ({ onClick }) => h(ToolButton, { label: "Reply", icon: ReplyIcon, onClick });

  const chip = (mine) => ({
    display: "inline-flex",
    maxWidth: "100%",
    borderRadius: "var(--radius-capsule)",
    background: mine
      ? "var(--reaction-self-surface, var(--affordance-reaction-self))"
      : "var(--reaction-surface, var(--affordance-reaction))",
  });

  /** Buzz's reaction chips: one per emoji, a count once two people chose it,
   * yours tinted; choosing one toggles yours. */
  function Reactions({ groupId, message, me, name }) {
    if (!message.reactions.length) return null;
    return h(
      "div",
      {
        role: "group",
        "aria-label": "Reactions",
        style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-1)", marginTop: "var(--space-1h)", userSelect: "none" },
      },
      message.reactions.map((reaction) => {
        const mine = reaction.senders.includes(me);
        const grouped = reaction.senders.length > 1;
        const who = reactors(reaction.senders, me, name).join(", ");
        const size = grouped ? "caption" : "sm";
        return h(
          "span",
          { key: reaction.emoji, className: "buzz-compact-controls", style: chip(mine) },
          h(
            "button",
            {
              type: "button",
              "data-buzz-ui": "",
              className: "buzz-button",
              "data-variant": "plain",
              "data-size": size,
              "data-button-shape": grouped ? "capsule" : "icon",
              ...(!grouped && { "data-icon-variant": "plain", "data-icon-shape": "control", "data-icon-size": size }),
              "aria-pressed": mine,
              "aria-label": `${reaction.emoji}: ${grouped ? `${reaction.senders.length} people` : who}`,
              title: who,
              style: { color: mine ? "var(--reaction-self-ink, var(--text-reaction-self))" : "var(--reaction-ink, var(--text-standard))" },
              onClick: () => void toggle(groupId, message.id, reaction.emoji),
            },
            h(
              "span",
              { className: "buzz-button-label", style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1)" } },
              h("span", { "aria-hidden": true, style: { fontSize: "var(--text-caption)", lineHeight: 1 } }, reaction.emoji),
              grouped && h("span", { className: "text-caption", style: { fontVariantNumeric: "tabular-nums" } }, reaction.senders.length),
            ),
          ),
        );
      }),
      h("span", { style: chip(false) }, h(ReactionButton, { groupId, messageId: message.id })),
    );
  }

  const quoteText = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 };

  /** The message a reply answers, above it; choosing it shows that message. */
  function Quote({ quote, name }) {
    const text = quote.text?.replace(/\s+/g, " ").trim();
    const show = () => {
      const target = globalThis.document?.querySelector(`[data-message-id="${quote.id}"]`);
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    return h(
      "button",
      {
        type: "button",
        className: "text-caption",
        "aria-label": `Reply to ${name}: ${text || "message"}. Show it`,
        onClick: show,
        style: {
          display: "inline-flex",
          alignItems: "center",
          gap: "var(--space-1h)",
          maxWidth: "min(100%, 32rem)",
          margin: "0 0 var(--space-1)",
          padding: "var(--space-1) var(--space-2)",
          border: 0,
          borderInlineStart: "2px solid var(--border-standard)",
          borderRadius: "var(--radius-control)",
          background: "var(--surface-inset)",
          color: "var(--text-subtle)",
          font: "inherit",
          textAlign: "start",
          cursor: "pointer",
        },
      },
      h(QuoteIcon),
      h("span", { style: { color: "var(--text-standard)", fontWeight: 600, flex: "none" } }, name),
      h("span", { style: quoteText }, text || "Original message unavailable"),
    );
  }

  /** The composer's reply bar, as Buzz draws its "Editing message" one. */
  function ReplyContext({ name, text, cancel }) {
    return h(
      "div",
      {
        className: "text-caption",
        style: {
          display: "flex",
          alignItems: "center",
          gap: "var(--space-2)",
          padding: "var(--space-2) var(--space-3)",
          paddingInlineEnd: "var(--space-2)",
          color: "var(--text-standard)",
          background: "var(--surface-inset)",
          borderRadius: "var(--radius-control)",
        },
      },
      h(Svg, { size: 18 }, GLYPHS.quote.map((d) => h("path", { key: d, d }))),
      h(
        "div",
        { style: { display: "flex", gap: "var(--space-1)", flex: 1, minWidth: 0 } },
        h("span", { style: { flex: "none" } }, "Replying to ", h("strong", null, name)),
        text && h("span", { style: { ...quoteText, color: "var(--text-subtle)" } }, text.replace(/\s+/g, " ")),
      ),
      h(ToolButton, { label: "Cancel reply", icon: CloseIcon, onClick: cancel }),
    );
  }
  return { ReactionButton, ReplyButton, Reactions, Quote, ReplyContext };
}
