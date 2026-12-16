// A compact reaction picker in plain DOM with Buzz's popover and button
// classes: Buzz's own emoji picker is not offered to plugins.

export const EMOJI = [
  "👍", "❤️", "😂", "🎉", "😮", "😢", "🙏", "🔥",
  "👀", "✅", "💯", "🙌", "👏", "🤔", "😅", "😍",
  "🥳", "😎", "🤝", "💪", "✨", "🚀", "💡", "⭐",
  "😊", "🙂", "😉", "😆", "🤣", "😭", "😬", "🙃",
  "😴", "🤯", "😱", "😡", "👎", "👋", "🫡", "🤞",
  "☕", "🍕", "🎂", "🌟", "💜", "💚", "💙", "🖤",
];
const COLUMNS = 8;
const EDGE = 8;

/** Opens the picker by `anchor`; `pick(emoji)` on a choice. Returns its close. */
export function openPicker(anchor, pick, onClosed) {
  const doc = anchor.ownerDocument;
  const win = doc.defaultView;
  let closed = false;
  const positioner = doc.createElement("div");
  positioner.className = "buzz-popover-positioner";
  Object.assign(positioner.style, { position: "fixed", left: "0", top: "0", visibility: "hidden" });
  const popup = doc.createElement("div");
  popup.className = "buzz-popover-popup text-body";
  popup.setAttribute("data-buzz-ui", "");
  popup.setAttribute("data-size", "default");
  popup.setAttribute("data-padding", "list");
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", "Add reaction");
  popup.tabIndex = -1;
  const grid = doc.createElement("div");
  Object.assign(grid.style, { display: "grid", gridTemplateColumns: `repeat(${COLUMNS}, auto)`, gap: "var(--space-half)" });
  const buttons = EMOJI.map((emoji) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "buzz-button";
    for (const [key, value] of Object.entries({
      "data-buzz-ui": "",
      "data-variant": "ghost",
      "data-size": "sm",
      "data-button-shape": "icon",
      "data-icon-variant": "ghost",
      "data-icon-shape": "control",
      "data-icon-size": "sm",
      "aria-label": emoji,
    }))
      button.setAttribute(key, value);
    button.tabIndex = -1;
    const label = doc.createElement("span");
    label.className = "buzz-button-label";
    label.style.fontSize = "1.25rem";
    label.style.lineHeight = "1";
    label.textContent = emoji;
    button.append(label);
    button.addEventListener("click", () => {
      close(true);
      pick(emoji);
    });
    grid.append(button);
    return button;
  });
  popup.append(grid);
  positioner.append(popup);
  doc.body.append(positioner);

  const rect = anchor.getBoundingClientRect();
  const width = popup.offsetWidth;
  const height = popup.offsetHeight;
  let top = rect.bottom + 4;
  const below = top + height <= win.innerHeight - EDGE;
  if (!below) top = rect.top - 4 - height;
  const left = Math.max(EDGE, Math.min(rect.right - width, win.innerWidth - EDGE - width));
  popup.setAttribute("data-side", below ? "bottom" : "top");
  popup.style.setProperty("--transform-origin", below ? "top right" : "bottom right");
  Object.assign(positioner.style, { left: `${left}px`, top: `${Math.max(EDGE, top)}px`, visibility: "" });
  popup.setAttribute("data-starting-style", "");
  win.requestAnimationFrame(() => win.requestAnimationFrame(() => popup.removeAttribute("data-starting-style")));

  const focus = (index) => buttons[(index + buttons.length) % buttons.length].focus({ preventScroll: true });
  popup.addEventListener("keydown", (event) => {
    const at = buttons.indexOf(doc.activeElement);
    const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS };
    if (event.key in moves) focus(at < 0 ? 0 : at + moves[event.key]);
    else if (event.key === "Home") focus(0);
    else if (event.key === "End") focus(-1);
    else if (event.key === "Escape") close(true);
    else if (event.key === "Tab") return close(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  const outside = (event) => {
    if (!positioner.contains(event.target) && !anchor.contains(event.target)) close(false);
  };
  const scrolled = (event) => {
    if (!positioner.contains(event.target)) close(false);
  };
  const blurred = () => close(false);
  function close(restoreFocus) {
    if (closed) return;
    closed = true;
    popup.setAttribute("data-ending-style", "");
    win.setTimeout(() => positioner.remove(), 150);
    doc.removeEventListener("pointerdown", outside, true);
    doc.removeEventListener("scroll", scrolled, true);
    win.removeEventListener("blur", blurred);
    win.removeEventListener("resize", blurred);
    anchor.setAttribute("aria-expanded", "false");
    if (restoreFocus) anchor.focus({ preventScroll: true });
    onClosed();
  }
  anchor.setAttribute("aria-expanded", "true");
  focus(0);
  doc.addEventListener("pointerdown", outside, true);
  doc.addEventListener("scroll", scrolled, true);
  win.addEventListener("blur", blurred);
  win.addEventListener("resize", blurred);
  return close;
}
