// Copying text and saying so, on hosts old and new.

/** Copies `text`. Buzz 1.0.19+ writes through the host: WebKit refuses
 * `navigator.clipboard` once host traffic (every wn line the plugin reads)
 * has cleared the click's activation. Older hosts copy synchronously inside
 * the click first, while the activation still holds. */
export async function writeClipboard(host, text) {
  if (typeof host?.writeClipboardText === "function") return host.writeClipboardText(text);
  if (copyInPlace(text)) return undefined;
  if (!globalThis.navigator?.clipboard?.writeText) throw new Error("Copying isn't available here.");
  return globalThis.navigator.clipboard.writeText(text);
}

function copyInPlace(text) {
  const doc = globalThis.document;
  if (typeof doc?.execCommand !== "function") return false;
  const focused = doc.activeElement;
  const area = doc.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  Object.assign(area.style, { position: "fixed", top: "0", left: "0", opacity: "0", pointerEvents: "none" });
  doc.body.append(area);
  area.select();
  let copied = false;
  try {
    copied = doc.execCommand("copy");
  } catch {}
  area.remove();
  focused?.focus?.({ preventScroll: true });
  return copied;
}

/** A host toast, or on hosts without one, a card in Buzz's toast markup. */
export function notify(kit, message, tone = "success") {
  try {
    if (typeof kit?.toast === "function") return void kit.toast({ message, tone });
  } catch {}
  const doc = globalThis.document;
  if (!doc?.body) return;
  const frame = doc.createElement("div");
  Object.assign(frame.style, {
    position: "fixed",
    top: "var(--space-2)",
    right: "var(--space-2)",
    width: "min(26.25rem, calc(100vw - 2 * var(--space-2)))",
    zIndex: "var(--layer-toast, 1000)",
  });
  const card = doc.createElement("div");
  card.className = "buzz-toast floating-surface";
  card.setAttribute("data-buzz-ui", "");
  card.setAttribute("data-type", tone);
  card.setAttribute("role", tone === "error" ? "alert" : "status");
  const heading = doc.createElement("div");
  heading.className = "buzz-toast-heading";
  const body = doc.createElement("div");
  body.className = "buzz-toast-message";
  const title = doc.createElement("div");
  title.className = "buzz-toast-title text-label-sm";
  title.textContent = message;
  body.append(title);
  heading.append(body);
  card.append(heading);
  frame.append(card);
  doc.body.append(frame);
  setTimeout(() => frame.remove(), tone === "error" ? 6000 : 3000);
}
