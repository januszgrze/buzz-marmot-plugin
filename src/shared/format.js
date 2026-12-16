// Small display formatting helpers.

export function shortKey(key) {
  return key ? `${key.slice(0, 10)}…${key.slice(-6)}` : "";
}

/** A time in seconds (wn's) or milliseconds as ISO 8601, null when there is none. */
export const iso = (at) => (at ? new Date(at > 1e12 ? at : at * 1000).toISOString() : null);
