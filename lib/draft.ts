/** Half-filled forms, kept in this browser tab only, so leaving a page or a refresh does not lose them. */
const PREFIX = "draft:";

export function readDraft<T>(key: string): T | null {
  try {
    const text = sessionStorage.getItem(PREFIX + key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}
/** Null takes it out. A browser that allows no storage only loses the draft. */
export function keepDraft(key: string, text: string | null) {
  try {
    if (text === null) sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, text);
  } catch {}
}
/** Farmers' details must not stay for the next person. */
export function forgetDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {}
}
