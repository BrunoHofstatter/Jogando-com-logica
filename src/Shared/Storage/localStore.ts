/** Holds values the browser refused to store (blocked or full storage) until the page reloads. */
const memory = new Map<string, string>();

export function readLocal(key: string): string | null {
  const remembered = memory.get(key);
  if (remembered !== undefined) return remembered;
  try { return window.localStorage.getItem(key); }
  catch { return null; }
}

export function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
    memory.delete(key);
  } catch { memory.set(key, value); }
}

export function removeLocal(key: string): void {
  memory.delete(key);
  try { window.localStorage.removeItem(key); }
  catch { /* Nothing was stored. */ }
}

/** For bulk deletions made directly on the browser's storage. Returns how many values were forgotten. */
export function forgetUnsaved(matches: (key: string) => boolean): number {
  const keys = [...memory.keys()].filter(matches);
  keys.forEach((key) => memory.delete(key));
  return keys.length;
}
