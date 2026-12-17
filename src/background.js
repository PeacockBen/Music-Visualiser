// Feed Dream background service worker.
// Opens the full-screen viewer and collects pins from the signed-in Pinterest home feed.

import { pageCollector } from './collector.js';

const VIEWER_URL = chrome.runtime.getURL('viewer.html');
const FEED_KEY = 'feed';

chrome.action.onClicked.addListener(async () => {
  // Reuse an open viewer if there is one.
  const tabs = await chrome.tabs.query({ url: VIEWER_URL });
  if (tabs.length) {
    const t = tabs[0];
    await chrome.windows.update(t.windowId, { focused: true, state: 'fullscreen' });
    await chrome.tabs.update(t.id, { active: true });
    return;
  }
  await chrome.windows.create({ url: VIEWER_URL, state: 'fullscreen', focused: true });
});

let refreshing = null;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'refreshFeed') {
    if (!refreshing) {
      refreshing = refreshFeed(msg.max || 30, !!msg.continue, msg.knownIds || []).finally(() => { refreshing = null; });
    }
    refreshing.then(sendResponse, (err) => {
      const m = String(err?.message || err);
      sendResponse({ ok: false, error: /error page|ERR_|too long/i.test(m) ? 'unreachable' : m });
    });
    return true; // async response
  }
  if (msg?.type === 'openPin') {
    openPin(msg.url).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'openLogin') {
    openPin('https://www.pinterest.com/login/').then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'toggleFullscreen') {
    chrome.windows.get(msg.windowId).then((w) =>
      chrome.windows.update(w.id, { state: w.state === 'fullscreen' ? 'maximized' : 'fullscreen' })
    ).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

// Open a link in a normal browser window (not over the full-screen viewer).
async function openPin(url) {
  const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const normal = wins.find((w) => w.state !== 'fullscreen');
  if (normal) {
    await chrome.tabs.create({ windowId: normal.id, url, active: true });
    await chrome.windows.update(normal.id, { focused: true });
  } else {
    await chrome.windows.create({ url, state: 'maximized', focused: true });
  }
}

function waitForTabComplete(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Pinterest took too long to load'));
    }, timeoutMs);
    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => {
      if (t.status === 'complete') listener(tabId, { status: 'complete' });
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fetches the next batch of pins. With cont, it carries on from where the last
// batch stopped in the home feed (Pinterest's page bookmark) and skips pins
// already seen, so each batch is new; if that runs dry it starts from the top.
async function refreshFeed(max, cont, knownIds) {
  const prevFeed = (await chrome.storage.local.get(FEED_KEY))[FEED_KEY];
  const startBookmark = cont && prevFeed ? prevFeed.bookmark || null : null;
  // Always use our own background tab so we never disturb a tab Ben is using.
  const tab = await chrome.tabs.create({ url: 'https://www.pinterest.com/', active: false });
  try {
    await waitForTabComplete(tab.id, 45000);
    await sleep(2500); // let the app hydrate
    const t = await chrome.tabs.get(tab.id);
    if (/\/login|\/signup/i.test(t.url || '')) {
      return { ok: false, error: 'not_logged_in' };
    }
    const run = async (bm) => (await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: pageCollector,
      args: [max, bm, cont ? knownIds : []],
    }))[0]?.result;
    let out = await run(startBookmark);
    if (startBookmark && (!out || out.error || !out.pins.length)) out = await run(null);
    if (!out || out.error) {
      return { ok: false, error: out?.error || 'collector_failed', debug: out?.debug };
    }
    const pins = out.pins.filter((p) => p.url && !p.promoted);
    if (!pins.length) return { ok: false, error: 'no_pins', debug: out.debug };
    const feed = { pins, bookmark: out.bookmark || null, fetchedAt: Date.now(), collectorVersion: 3, debug: out.debug };
    await chrome.storage.local.set({ [FEED_KEY]: feed });
    return { ok: true, count: pins.length, debug: out.debug };
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}
