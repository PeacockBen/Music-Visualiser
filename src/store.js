// chrome.storage.local with a localStorage fallback (used when testing the page outside the extension).
const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

export async function get(key) {
  if (hasChrome) return (await chrome.storage.local.get(key))[key];
  const v = localStorage.getItem('fd_' + key);
  return v ? JSON.parse(v) : undefined;
}

export async function set(key, value) {
  if (hasChrome) return chrome.storage.local.set({ [key]: value });
  localStorage.setItem('fd_' + key, JSON.stringify(value));
}

export function sendMessage(msg) {
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
    return chrome.runtime.sendMessage(msg);
  }
  return Promise.resolve({ ok: false, error: 'not_in_extension' });
}

export const inExtension = !!hasChrome;
