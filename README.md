# Feed Dream

A slow full-screen visualiser made from your own Pinterest home feed.
Runs entirely on your computer as a private Chrome extension. Nothing is published anywhere.

## Install

1. Put this folder somewhere it can stay, for example `Documents\Feed Dream`.
   (If you got a .zip, right-click it, choose **Extract All**, and keep the extracted folder.)
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (switch in the top-right corner).
4. Click **Load unpacked** and choose this folder (the one that contains `manifest.json`).
5. Click the puzzle-piece icon in Chrome's toolbar and pin **Feed Dream** so its icon is always visible.

Chrome may sometimes show a note about "developer mode extensions" on startup. That's normal for
private extensions; just dismiss it.

## Use

- Make sure you're logged in to Pinterest in Chrome.
- Click the Feed Dream icon (or press **Alt+Shift+P**). It opens full screen.
- The first time, it quietly opens Pinterest in a background tab, collects your home feed, reads each
  pin's colours, and closes the tab again. After that it starts instantly and refreshes in the background.

| Key | Action |
| --- | --- |
| Space | Pause / resume |
| → / ← | Next / previous image |
| H | Hide / show the controls (or use the × top-right, and click the picture to bring them back) |
| O or double-click | Open the current pin on Pinterest |
| F | Toggle full screen |
| Esc | Close |

Hide the controls with the **×** in the top-right corner; click anywhere on the picture to show or hide them. Each section of the panel folds away with its little arrow. Hover over any setting to see what it does. Every change is live.
Save your favourite combinations with **Save as…**.

Tick **Random** under Idle time (or Change time) and the label changes to "anything up to": each image then
idles (or changes) for a random time up to that value, so you never know when it will start changing.

Times can be dragged on the slider, picked from the quick buttons, or typed: `90`, `2m`, `1h 30m` or `2:30` all work.

## Fresh images

Pins are fetched 30 at a time. A few images before a batch runs out, the next 30 are quietly fetched from
further down your home feed, so the next round is made of pins you haven't seen yet. After 10 automatic refreshes in a row it asks "Are you still
there?" before fetching more; until you answer it keeps playing the images it already has.

## Night mode and sleep timer

**Look → Night mode** makes everything much darker and warmer (less blue light) with softer highlights, and
**Night brightness** goes far below your screen's lowest setting. **Sleep timer** fades to black over the last
minute, then stops drawing and lets the computer sleep. Click or press a key to wake it.

## Updating

When the files in this folder change, go to `chrome://extensions` and click the circular reload arrow
on the Feed Dream card.

## If something goes wrong

- "Not logged in": log in at pinterest.com in Chrome, then press **Try again**.
- No images / odd results: press **Refresh feed** in the panel. Pinterest occasionally changes its site,
  which can need a small fix to `src/collector.js`.
- Stuttering: auto quality lowers the render resolution until it runs at about 60 fps.
- Very slow (a few fps) and a warning about your graphics card: Chrome is drawing in software. Turn on
  Chrome Settings → System → **Use graphics acceleration when available** and relaunch Chrome.
