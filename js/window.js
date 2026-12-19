// Desktop wiring: setup, window options, placement, shortcut and icon.
// Every function takes the `desktop` namespace so it can be driven by a fake.
import { loadToday } from "./steps.js";

export const BAR = { width: 560, height: 50, maxHeight: 420, bottomGap: 96 }; // height: the input row (48) and its border
// Space the bar needs besides the answer: panel padding and borders, sources,
// the Copy row, a note, the input row and the frame's padding.
export const CHROME_BUDGET = 215;
export const BAR_OPTIONS = {
  // dragHeight 0: a frameless window otherwise keeps a 28 px drag strip on top.
  frame: false, transparent: true, alwaysOnTop: true, hasShadow: false, resizable: false,
  dragHeight: 0, width: BAR.width, height: BAR.height,
};
export const SETUP_OPTIONS = { width: 480, height: 360 };
// While Claude or dailyOS is being asked, Claude may show its own "Give this
// artifact access?" dialog inside this window. The window grows to fit it;
// the part above the bar is see-through.
export const CONSENT_ROOM = 280;
export function windowHeight(content, phase) {
  return phase === "thinking" || phase === "saving" ? Math.max(content, CONSENT_ROOM) : content;
}
// The shortcut per computer. On Windows a global shortcut can't use
// Control + Alt or the Windows key, which leaves Control or Alt with Shift.
export const SHORTCUTS = {
  mac: { accelerator: "Alt+Command+X", label: "Option + Command + X", confirm: "⌘↩" },
  windows: { accelerator: "Alt+Shift+X", label: "Alt + Shift + X", confirm: "Ctrl+Enter" },
};

// "win32" is Windows; everything else gets the Mac's keys.
export function systemOf(platform) { return platform === "win32" ? "windows" : "mac"; }

// Before the desktop app answers, or outside it: a guess from the browser.
export function guessSystem(nav = globalThis.navigator) {
  const p = (nav && ((nav.userAgentData && nav.userAgentData.platform) || nav.userAgent)) || "";
  return /win/i.test(p) && !/darwin|mac/i.test(p) ? "windows" : "mac";
}

// What an option reads when the window is made without it.
const DEFAULTS = { frame: true, transparent: false, alwaysOnTop: false, hasShadow: true, resizable: true, dragHeight: 28 };

// What follows the code in "CODE: detail", if anything, for a line.
function detail(e) {
  const rest = String((e && e.message) || "").split(":").slice(1).join(":").trim();
  return rest ? ` (${rest.slice(0, 80)})` : "";
}

// One line for a desktop call that rejected with "CODE: detail".
export function desktopLine(e) {
  const code = String((e && e.message) || e || "").split(":")[0].trim();
  switch (code) {
    case "EPERM": return "Balloon isn't allowed to do that. Check its permissions.";
    case "ENOTSUP": return "That isn't available right now.";
    case "ENOSYS": return "That is turned off on this computer.";
    case "EAGAIN": return "Too many shortcuts are in use.";
    case "EINVAL": return `The window options were refused${detail(e)}.`;
    default: return `Couldn't set up the window${detail(e)}.`;
  }
}

export async function needsSetup(desktop) {
  const s = await desktop.permissions.state();
  return s.overlay !== "granted" || s.shortcuts !== "granted";
}

let optionsAsked = false;

// setOptions rebuilds the window and reloads the page when options differ,
// so ask at most once per load and only when `applied` really differs.
export async function ensureOptions(desktop, want) {
  if (optionsAsked) return;
  const { applied } = await desktop.window.getOptions();
  const value = (o, key) => (o && o[key] !== undefined ? o[key] : DEFAULTS[key]);
  const keys = new Set([...Object.keys(DEFAULTS), ...Object.keys(want)]);
  if ([...keys].every((k) => value(applied, k) === value(want, k))) return;
  optionsAsked = true;
  let result;
  try {
    result = await desktop.window.setOptions(want);
  } catch (e) {
    // An older Claude desktop app refuses options it doesn't know, such as
    // dragHeight. Ask again without it: the bar still works, with the strip.
    if (!String((e && e.message) || e).startsWith("EINVAL") || !("dragHeight" in want)) throw e;
    const { dragHeight, ...rest } = want;
    result = await desktop.window.setOptions(rest);
  }
  return result && result.applied;
}

export async function runSetup(desktop, sample, mcp) {
  const out = { claude: false, dailyos: false };
  try {
    await desktop.permissions.request(["overlay", "shortcuts"]);
  } catch (e) {
    out.permissionError = desktopLine(e);
  }
  try {
    if (!sample) throw { code: "not_granted" };
    // With web search when it's on, so Claude asks for that here, in the big
    // window, and not later in the bar.
    const limits = typeof sample.limits === "function" ? await sample.limits().catch(() => null) : null;
    await sample("Reply with the word OK.", { modelTier: "quick", cache: false, ...(limits && limits.webSearch ? { webSearch: true } : {}) });
    out.claude = true;
  } catch (e) {
    out.claudeCode = (e && e.code) || "unknown";
  }
  out.dailyos = Boolean(await loadToday(mcp));
  return out;
}

// Resolves "next_open" when the window options were only saved for the next
// launch (during the install): the window then stays up to say so.
export async function startBar(desktop, { onShortcut, onBlur, accelerator = SHORTCUTS.mac.accelerator }) {
  const applied = await ensureOptions(desktop, BAR_OPTIONS);
  // Without this the bar shows only on the desktop it was made on; the
  // shortcut still works, so a refusal here is not fatal.
  await desktop.window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }).catch(() => {});
  const registered = await desktop.globalShortcut.register(accelerator, onShortcut);
  if (!registered) throw new Error("EBUSY: shortcut taken");
  window.addEventListener("blur", onBlur);
  if (applied === "next_open") return "next_open";
  await desktop.window.hide();
  return "now";
}

// macOS can move you to the desktop (Space) where the bar's window last was,
// bringing that desktop's apps forward. Joining every desktop right before
// each show keeps the bar over the app you are in. A refusal still shows it.
export async function showBar(desktop) {
  await desktop.window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }).catch(() => {});
  await desktop.window.show();
}

// A bar that is up changes only its height, from the bottom edge it was placed
// at. The edge is kept, not read back from the window: a read during a resize
// can give the old size and walk the bar down.
export async function growBar(desktop, height, anchor) {
  const h = Math.min(BAR.maxHeight, Math.max(BAR.height, Math.round(height)));
  await desktop.window.setBounds({ x: anchor.x, y: anchor.bottom - h, width: BAR.width, height: h });
}

export async function fitBar(desktop, height) {
  const displays = await desktop.screen.getAllDisplays();
  const main = displays.find((d) => d.bounds.x === 0 && d.bounds.y === 0) || displays[0];
  if (!main) throw new Error("ENOTSUP: no display");
  const area = main.workArea;
  const h = Math.min(BAR.maxHeight, Math.max(BAR.height, Math.round(height)));
  const anchor = { x: area.x + Math.round((area.width - BAR.width) / 2), bottom: area.y + area.height - BAR.bottomGap };
  await desktop.window.setBounds({ x: anchor.x, y: anchor.bottom - h, width: BAR.width, height: h });
  return anchor;
}

export async function setIcon(desktop) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const g = canvas.getContext("2d");
  g.fillStyle = "#262624";
  g.beginPath();
  g.roundRect(0, 0, 256, 256, 56);
  g.fill();
  g.fillStyle = "#d97757";
  g.beginPath();
  // A four-point spark, like the one in the bar.
  g.moveTo(128, 44);
  g.quadraticCurveTo(138, 118, 212, 128);
  g.quadraticCurveTo(138, 138, 128, 212);
  g.quadraticCurveTo(118, 138, 44, 128);
  g.quadraticCurveTo(118, 118, 128, 44);
  g.fill();
  await desktop.app.dock.setIcon(canvas.toDataURL("image/png"));
}
