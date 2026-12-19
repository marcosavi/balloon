import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ensureOptions, SETUP_OPTIONS, BAR_OPTIONS, BAR, CHROME_BUDGET } from "../js/window.js";

const css = readFileSync(new URL("../css/bar.css", import.meta.url), "utf8");
const cap = (selector) => Number(new RegExp(`${selector}[^}]*max-height:\\s*(\\d+)px`).exec(css)?.[1]);

test("the tallest answer plus the rest of the bar fits the window", () => {
  assert.ok(cap("\\.answer-scroll") + CHROME_BUDGET <= BAR.maxHeight);
});

test("the preview's text scrolls so Confirm and Cancel stay in view", () => {
  assert.ok(cap("\\.preview dd") + CHROME_BUDGET <= BAR.maxHeight);
  assert.match(css, /\.preview dd[^}]*overflow-y:\s*auto/);
});

const fake = (applied) => {
  const calls = [];
  return { calls, window: {
    getOptions: async () => ({ options: applied, applied }),
    setOptions: async (o) => { calls.push(o); },
  } };
};

// ensureOptions asks at most once per load, so each case runs in a fresh import.
const fresh = async () => (await import(`../js/window.js?${Math.random()}`)).ensureOptions;

test("setup size is applied when only width and height differ", async () => {
  const d = fake({ width: 800, height: 600 });
  await (await fresh())(d, SETUP_OPTIONS);
  assert.deepEqual(d.calls, [SETUP_OPTIONS]);
});

test("setup rebuilds a window that has the bar options", async () => {
  const d = fake({ ...BAR_OPTIONS });
  await (await fresh())(d, SETUP_OPTIONS);
  assert.equal(d.calls.length, 1);
});

test("equal options are not set again", async () => {
  const d = fake({ ...SETUP_OPTIONS });
  await (await fresh())(d, SETUP_OPTIONS);
  assert.equal(d.calls.length, 0);
});

test("asks at most once per load", async () => {
  const d = fake({ width: 1, height: 1 });
  await ensureOptions(d, SETUP_OPTIONS);
  await ensureOptions(d, SETUP_OPTIONS);
  assert.equal(d.calls.length, 1);
});

test("the bar window has no drag strip on top", () => {
  assert.equal(BAR_OPTIONS.dragHeight, 0);
  assert.equal(BAR_OPTIONS.frame, false);
});

test("ensureOptions reports when the options only apply at the next launch", async () => {
  const d = { window: {
    getOptions: async () => ({ options: {}, applied: {} }),
    setOptions: async () => ({ applied: "next_open", reloading: false, options: {} }),
  } };
  assert.equal(await (await fresh())(d, BAR_OPTIONS), "next_open");
});

test("the bar sits flush in its window: no padding around it", () => {
  assert.doesNotMatch(/#app\s*\{[^}]*\}/.exec(css)[0], /padding/);
});

test("the Mac and Windows each get a shortcut they allow", async () => {
  const { SHORTCUTS, systemOf } = await import("../js/window.js");
  assert.equal(SHORTCUTS.mac.accelerator, "Alt+Command+X");
  assert.equal(SHORTCUTS.mac.label, "Option + Command + X");
  assert.equal(SHORTCUTS.windows.accelerator, "Alt+Shift+X");
  assert.equal(SHORTCUTS.windows.label, "Alt + Shift + X");
  // Windows refuses Control + Alt and the Windows key in a global shortcut.
  assert.doesNotMatch(SHORTCUTS.windows.accelerator, /Command|Super|Meta|Control\+Alt|Alt\+Control/);
  assert.equal(systemOf("win32"), "windows");
  assert.equal(systemOf("darwin"), "mac");
  assert.equal(systemOf(undefined), "mac");
});

test("outside the app the system is guessed from the browser", async () => {
  const { guessSystem } = await import("../js/window.js");
  assert.equal(guessSystem({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }), "windows");
  assert.equal(guessSystem({ userAgentData: { platform: "Windows" } }), "windows");
  assert.equal(guessSystem({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }), "mac");
  assert.equal(guessSystem(undefined), "mac");
});

test("the bar registers the shortcut it is given", async () => {
  const { startBar } = await import(`../js/window.js?${Math.random()}`);
  const seen = [];
  const d = { window: {
    getOptions: async () => ({ options: {}, applied: {} }),
    setOptions: async () => ({ applied: "now" }),
    setVisibleOnAllWorkspaces: async () => {},
    hide: async () => {},
  }, globalShortcut: { register: async (a) => { seen.push(a); return true; } } };
  globalThis.window ??= { addEventListener() {} };
  await startBar(d, { accelerator: "Alt+Shift+X", onShortcut() {}, onBlur() {} });
  assert.deepEqual(seen, ["Alt+Shift+X"]);
});

test("an app that refuses dragHeight gets the bar options without it", async () => {
  const calls = [];
  const d = { window: {
    getOptions: async () => ({ options: {}, applied: {} }),
    setOptions: async (o) => {
      calls.push(o);
      if ("dragHeight" in o) throw new Error("EINVAL: unknown option dragHeight");
      return { applied: "now", reloading: true, options: o };
    },
  } };
  assert.equal(await (await fresh())(d, BAR_OPTIONS), "now");
  assert.equal(calls.length, 2);
  assert.equal("dragHeight" in calls[1], false);
  assert.equal(calls[1].transparent, true);
});

test("a refusal for another reason still reaches the bar's line, with its detail", async () => {
  const { desktopLine } = await import("../js/window.js");
  assert.equal(desktopLine(new Error("EINVAL: bad width")), "The window options were refused (bad width).");
  const d = { window: {
    getOptions: async () => ({ options: {}, applied: {} }),
    setOptions: async () => { throw new Error("EINVAL: bad width"); },
  } };
  await assert.rejects((await fresh())(d, SETUP_OPTIONS), /EINVAL/);
});

test("nothing paints the window behind the bar", () => {
  const root = /:root\s*\{[^}]*\}/.exec(css)[0];
  assert.doesNotMatch(root, /color-scheme/);
  assert.match(css, /html, body \{[^}]*background: transparent/);
});

test("the window has room for Claude's access dialog while it asks", async () => {
  const { windowHeight, CONSENT_ROOM } = await import("../js/window.js");
  assert.equal(windowHeight(50, "thinking"), CONSENT_ROOM);
  assert.equal(windowHeight(50, "saving"), CONSENT_ROOM);
  assert.equal(windowHeight(50, "idle"), 50);
  assert.equal(windowHeight(150, "answer"), 150);
  assert.ok(CONSENT_ROOM <= BAR.maxHeight);
});

test("set up asks Claude with web search when it's on", async () => {
  const { runSetup } = await import("../js/window.js");
  const seen = [];
  const sample = async (_, o) => { seen.push(o); return { text: "OK" }; };
  sample.limits = async () => ({ webSearch: true });
  const desktop = { permissions: { request: async () => ({}) } };
  await runSetup(desktop, sample, null);
  assert.equal(seen[0].webSearch, true);
});

test("an unknown window error says what it was", async () => {
  const { desktopLine } = await import("../js/window.js");
  assert.equal(desktopLine(new Error("EFOO: screen asleep")), "Couldn't set up the window (screen asleep).");
});

test("the bar joins the current desktop before it shows, so the screen doesn't switch", async () => {
  const { showBar } = await import("../js/window.js");
  const calls = [];
  const d = { window: {
    setVisibleOnAllWorkspaces: async (v, o) => { calls.push(["all", v, o]); },
    show: async () => { calls.push(["show"]); },
  } };
  await showBar(d);
  assert.deepEqual(calls, [["all", true, { visibleOnFullScreen: true }], ["show"]]);
});

test("the bar still shows when joining every desktop is refused", async () => {
  const { showBar } = await import("../js/window.js");
  let shown = false;
  const d = { window: {
    setVisibleOnAllWorkspaces: async () => { throw new Error("ENOSYS: off"); },
    show: async () => { shown = true; },
  } };
  await showBar(d);
  assert.equal(shown, true);
});

test("nothing in the bar drags the window, even with the app's drag strip", () => {
  assert.match(css, /\.bar, \.bar \* \{[^}]*-webkit-app-region:\s*no-drag/);
});

test("a bar that is up grows and shrinks from the bottom edge it was placed at", async () => {
  const { growBar, BAR } = await import("../js/window.js");
  const sets = [];
  const d = { window: { setBounds: async (b) => { sets.push(b); } } };
  const anchor = { x: 300, bottom: 750 };
  await growBar(d, 190, anchor);
  await growBar(d, 50, anchor);
  await growBar(d, 190, anchor);
  assert.deepEqual(sets.map((b) => b.y + b.height), [750, 750, 750]);
  assert.deepEqual(sets[0], { x: 300, y: 560, width: BAR.width, height: 190 });
});

test("placing the bar gives the edge it grows from", async () => {
  const { fitBar, BAR } = await import("../js/window.js");
  const d = { screen: { getAllDisplays: async () => [{ bounds: { x: 0, y: 0 }, workArea: { x: 0, y: 25, width: 1440, height: 875 } }] },
    window: { setBounds: async () => {} } };
  const anchor = await fitBar(d, 50);
  assert.deepEqual(anchor, { x: Math.round((1440 - BAR.width) / 2), bottom: 25 + 875 - BAR.bottomGap });
});
