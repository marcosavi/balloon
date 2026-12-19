import { errorLine, keyAction, keyFromEvent, oneShot, presentServers, SAVED_FADE_MS, startsFresh, connectorChips, isAppsCommand } from "./rules.js";
import { loadToday, standInToday, readMessage, askQuestion, saveLog, sortLine, askApps, confirmChange } from "./steps.js";
import { render, contentHeight } from "./view.js";
import { needsSetup, ensureOptions, runSetup, startBar, showBar, fitBar, growBar, setIcon, desktopLine, SETUP_OPTIONS, SHORTCUTS, systemOf, guessSystem, windowHeight } from "./window.js";

const FRAME_PAD = 0;  // the bar fills the window: no padding around it
const NOTE_GAP = 8;   // .desk-note's bottom margin

const fresh = () => ({
  phase: "idle", history: [], answer: null, pending: null,
  message: "", line: "", note: "", ok: true, change: null,
  apps: null,
});

let state = fresh();
let sample = null;
let mcp = null;
let keys = SHORTCUTS[guessSystem()];
let canSearch = false;
let today = null;
let todayPromise = null;
let controller = null;
let closeTimer = null;
let confirmOnce = null;
let previewShownAt = 0;  // a confirm key pressed before the preview showed doesn't count  // one press per preview: no double send
let present = null;
let lastShape = "";
let anchor = null; // where the bar was placed: it grows up from there
let noteShown = false;
let box = null;
let root = null;
let appEl = null;
let ready = Promise.resolve();
let desktop = null;
let barMode = false;
let shown = false;
let lastFit = 0;
let deskEl = null;
let fitNote = false;

let hideWindow = () => {};
export function setHideWindow(fn) { hideWindow = typeof fn === "function" ? fn : () => {}; }

const handlers = { onConfirm: () => confirm(), onCancel: () => cancel(), onEdit: () => edit(), onCopy: (btn) => copy(btn) };

function draw() {
  appEl.dataset.phase = state.phase;
  const spark = document.getElementById("spark");
  if (spark) spark.setAttribute("aria-pressed", String(Boolean(state.apps)));
  // A streaming answer redraws often: keep its scroll place, and don't
  // let a screen reader read every partial version.
  const before = root.querySelector(".answer-scroll");
  const top = before ? before.scrollTop : 0;
  root.setAttribute("aria-live", state.phase === "thinking" ? "off" : "polite");
  // Motion only when what the panel shows changes, not on each streamed word.
  const shape = `${state.phase}|${Boolean(state.apps)}|${Boolean(state.answer && state.answer.text)}`;
  root.classList.toggle("fresh", shape !== lastShape);
  lastShape = shape;
  render(root, state, { ...handlers, confirmLabel: keys.confirm });
  const after = root.querySelector(".answer-scroll");
  if (after && top) after.scrollTop = top;
  fit(false);
}

function deskNote(line) {
  if (!deskEl) {
    deskEl = document.createElement("div");
    deskEl.className = "desk-note";
    appEl.prepend(deskEl);
  }
  deskEl.textContent = line;
  fit(false);
}

function fit(force) {
  if (!barMode || !desktop) return;
  const noteHeight = deskEl ? Math.ceil(deskEl.getBoundingClientRect().height) + NOTE_GAP : 0;
  const height = windowHeight(contentHeight(root) + noteHeight + FRAME_PAD, state.phase);
  if (!force && height === lastFit) return;
  lastFit = height;
  const placing = force || !anchor;
  (placing ? fitBar(desktop, height).then((a) => { anchor = a; }) : growBar(desktop, height, anchor)).then(() => {
    if (fitNote && deskEl) { deskEl.remove(); deskEl = null; fitNote = false; }
  }, (e) => {
    if (String((e && e.message) || e).startsWith("ECANCELED")) return; // window hidden
    fitNote = true;
    deskNote(desktopLine(e));
  });
}

function ensureToday() {
  if (!mcp) return Promise.resolve(null);
  if (!todayPromise) {
    // A failed read isn't kept: the next message tries dailyOS again.
    const mine = loadToday(mcp).then((t) => {
      if (todayPromise === mine) { today = t; if (!t) todayPromise = null; }
      return t;
    });
    todayPromise = mine;
  }
  return todayPromise;
}

function reset() {
  if (controller) controller.abort();
  controller = null;
  clearTimeout(closeTimer);
  state = fresh();
  confirmOnce = null;
  present = null;
  today = null;
  todayPromise = null;
  noteShown = false;
  box.value = "";
  draw();
}

export function open() {
  // Each opening is a new chat (a change being sent finishes first).
  if (startsFresh(state.phase)) reset();
  clearTimeout(closeTimer);
  box.focus();
  ensureToday();
}

export function close() {
  reset();
  hideWindow();
}

// Hide the window; the running call and what was typed stay.
export function hideKeepingState() { hideWindow(); }

function failure(e, message) {
  const code = e && e.code;
  state = { ...state, phase: "error", pending: null, line: errorLine(code),
    answer: e && e.text ? { text: String(e.text), sources: [] } : null };
  if (!box.value) box.value = message;
  draw();
}

async function send() {
  const message = box.value.trim();
  if (!message) return;
  if (isAppsCommand(message)) { box.value = ""; showApps(); return; }
  hideApps();
  await ready;
  if (navigator.onLine === false) {
    state = { ...state, phase: "error", answer: null, note: "", line: errorLine("offline") };
    draw();
    return;
  }
  if (!sample) {
    state = { ...state, phase: "error", answer: null, note: "", line: errorLine("not_granted") };
    draw();
    return;
  }
  const mine = new AbortController();
  controller = mine;
  const current = () => controller === mine;
  state = { ...state, phase: "thinking", message, answer: null, pending: null, line: "", note: "" };
  box.value = "";
  draw();
  try {
    const t = await ensureToday();
    if (!current()) return;
    const log = await readMessage(message, t || standInToday(), sample, mine.signal);
    if (!current()) return;
    if (log && !t) {
      // It's a log, but dailyOS can't be reached: say so, keep the words.
      state = { ...state, phase: "error", answer: null, line: errorLine("dailyos_log") };
      if (!box.value) box.value = message;
      draw();
      controller = null;
      return;
    }
    if (log) {
      showPreview({ pending: log });
      return;
    }
    const apps = await connected();
    if (!current()) return;
    const kind = await sortLine(message, t || standInToday(), sample, apps, mine.signal);
    if (!current()) return;
    const onText = (text) => {
      if (!current() || typeof text !== "string") return;
      state = { ...state, answer: { text, sources: [] } };
      draw();
    };
    if (kind === "action" || kind === "apps") {
      const res = await askApps(state.history, message, sample,
        { present: apps, mcp, readOnly: kind !== "action", onText, signal: mine.signal, today: t });
      if (!current()) return;
      controller = null;
      if (res.tooMany) { failure({ code: "one_action" }, message); return; }
      if (res.change) { showPreview({ change: res.change, answer: null }); return; }
      finishAnswer(message, { text: res.text, sources: [] }, t);
      return;
    }
    const answer = await askQuestion(state.history, message, sample, {
      canSearch,
      signal: mine.signal,
      onText: (text) => {
        if (!current() || typeof text !== "string") return;
        state = { ...state, answer: { text, sources: [] } };
        draw();
      },
    });
    if (!current()) return;
    finishAnswer(message, answer, t);
  } catch (e) {
    if (!current()) return;
    controller = null;
    failure(e, message);
  }
}

function finishAnswer(message, answer, t) {
  {
    const firstOfOpening = state.history.length === 0;
    const history = [...state.history, { role: "user", content: message }, { role: "assistant", content: answer.text }];
    let note = "";
    if (!t && firstOfOpening && !noteShown) { note = errorLine("dailyos"); noteShown = true; }
    state = { ...state, phase: "answer", history, answer, note, line: "" };
    controller = null;
    draw();
  }
}

// Which connectors are there, asked once per bar; dailyOS is assumed on failure.
async function connected() {
  if (!mcp) return [];
  if (present) return present;
  try { present = presentServers(await mcp.listTools()); appsChecked = true; } catch { present = ["dailyOS"]; appsChecked = false; }
  return present;
}

let appsChecked = false;

// The apps row: which apps are connected, shown on "/" or a click on the spark.
async function showApps() {
  await ready;
  const list = await connected();
  state = { ...state, apps: { chips: connectorChips(mcp ? list : []), checked: Boolean(mcp) && appsChecked } };
  draw();
}

function hideApps() {
  if (!state.apps) return;
  state = { ...state, apps: null };
  draw();
}

export function toggleApps() { if (state.apps) hideApps(); else showApps(); }

function showPreview({ pending = null, change = null, answer }) {
  const shown = { pending, change };
  previewShownAt = performance.now();
  confirmOnce = oneShot(() => runConfirm(shown));
  state = { ...state, phase: "preview", pending, change, ...(answer === null ? { answer: null } : {}) };
  controller = null;
  draw();
}

function confirm() {
  if (state.phase !== "preview" || !confirmOnce) return;
  confirmOnce();
}

async function runConfirm({ pending, change }) {
  const mine = new AbortController();
  controller = mine;
  state = { ...state, phase: "saving" };
  draw();
  // Never retried: a failure drops the change and the person retypes.
  const result = change ? await confirmChange(change, mcp) : await saveLog(pending, mcp);
  if (controller !== mine) return;
  controller = null;
  confirmOnce = null;
  state = { ...state, phase: "saved", line: result.line, ok: result.ok, pending: null, change: null };
  draw();
  if (result.ok) closeTimer = setTimeout(close, SAVED_FADE_MS);
}

// Cancel drops the change; Edit drops it too and puts the words back.
function drop(keepWords) {
  if (state.phase !== "preview") return;
  confirmOnce = null;
  box.value = keepWords ? state.message : "";
  state = { ...state, phase: "idle", pending: null, change: null };
  draw();
  box.focus();
}
function cancel() { drop(false); }
function edit() { drop(true); }

async function copy(btn) {
  const text = state.answer && state.answer.text;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = "Copied";
  } catch {
    btn.textContent = "Couldn't copy";
  }
}

function onKeydown(event) {
  if (event.isComposing) return;
  // Return alone never confirms, not even through a focused button.
  // Command + Return on a Mac, Ctrl + Enter on Windows: either works anywhere.
  const mod = event.metaKey || event.ctrlKey;
  if ((event.key === "Enter" || event.key === " ") && !mod
      && (state.phase === "preview" || state.phase === "saving")) {
    event.preventDefault();
    return;
  }
  const action = keyAction(keyFromEvent(event), state.phase);
  if (!action) return;
  if (action === "confirm" && event.timeStamp < previewShownAt) { event.preventDefault(); return; }
  event.preventDefault();
  if (action === "close") close();
  else if (action === "send") send();
  else if (action === "confirm") confirm();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function actionButton(label, onClick, primary) {
  const b = el("button", primary ? "primary" : "", label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

// Outside the installed app: offer to install or open it, above the bar.
async function showOffer(install) {
  const box_ = el("div", "aside");
  appEl.prepend(box_);
  const offer = (state) => {
    if (state === "opened" || state === "cancelled") return; // keep the button
    box_.replaceChildren();
    const open = state === "installed" && typeof install.open === "function";
    if (open || state === "available") {
      box_.append(
        el("span", "", "Balloon floats over your other apps once it is installed."),
        actionButton(open ? "Open app" : "Install as app", () => {
          install[open ? "open" : "request"]().then(offer, (e) => deskNote(desktopLine(e)));
        }, true),
      );
    } else {
      box_.append(el("span", "", "This page works only in its desktop app: install it from the Claude desktop app, then open it from your apps."));
    }
  };
  try { offer(await install.state()); } catch { offer("unavailable"); }
}

function showSetup(d) {
  document.body.classList.add("setup");
  appEl.dataset.mode = "setup";
  const card = el("section", "setup-card");
  const lines = el("ul", "setup-lines");
  const actions = el("div", "actions");
  const go = actionButton("Set up", () => run(), true);
  actions.append(go);
  card.append(
    el("h1", "", "Set up Balloon"),
    el("p", "", `Balloon is a small bar that opens over any app when you press ${keys.label}. To do that it needs two permissions, then one ok from Claude and one from dailyOS. Nothing is stored.`),
    lines, actions,
  );
  appEl.prepend(card);
  const add = (text, cls) => lines.append(el("li", cls || "", text));

  async function run() {
    go.disabled = true;
    lines.replaceChildren();
    await ready;
    let result;
    try {
      result = await runSetup(d, sample, mcp);
    } catch (e) {
      add(desktopLine(e), "warn");
      go.disabled = false;
      return;
    }
    let states = {};
    try { states = await d.permissions.state(); } catch (e) { add(desktopLine(e), "warn"); }
    const missing = [];
    if (states.overlay !== "granted") missing.push("Balloon needs permission to float over other apps.");
    if (states.shortcuts !== "granted") missing.push(`Balloon needs permission to use ${keys.label}.`);
    for (const m of missing) add(m, "warn");
    if (result.permissionError && !missing.length) add(result.permissionError, "warn");
    if (!result.claude) add(errorLine(result.claudeCode), "warn");
    else if (!result.dailyos) add(errorLine("dailyos"), "note");
    const denied = [states.overlay, states.shortcuts].some((v) => v === "denied");
    if (denied && !actions.querySelector(".manage")) {
      const manage = actionButton("Open permissions", () => {
        d.permissions.manage().catch((e) => add(desktopLine(e), "warn"));
      });
      manage.classList.add("manage");
      actions.prepend(manage);
    }
    if (!missing.length && result.claude) {
      add("Ready. Press the shortcut anywhere to open the bar.", "ok");
      setTimeout(() => location.reload(), 1500);
      return;
    }
    go.disabled = false;
    go.textContent = "Try again";
  }
}

async function boot(claude) {
  const d = await use(claude, "desktop");
  if (!d || !d.window) {
    // Page, browser or the artifact panel: the bar works in the page itself.
    if (d && d.install) showOffer(d.install);
    await ready;
    open();
    return;
  }
  desktop = d;
  setIcon(d).catch(() => {});
  try {
    if (d.os && d.os.platform) { keys = SHORTCUTS[systemOf(await d.os.platform())]; draw(); }
  } catch { /* keep the guess */ }
  let setup = false;
  try {
    setup = await needsSetup(d);
    if (setup) await ensureOptions(d, SETUP_OPTIONS);
  } catch (e) {
    deskNote(desktopLine(e));
    return;
  }
  if (setup) { showSetup(d); return; }
  barMode = true;
  setHideWindow(() => {
    shown = false;
    d.window.hide().catch((e) => deskNote(desktopLine(e)));
  });
  const onShortcut = () => {
    if (shown) { hideKeepingState(); return; }
    shown = true;
    showBar(d).catch((e) => { shown = false; deskNote(desktopLine(e)); });
    fit(true);
    open();
  };
  try {
    const applied = await startBar(d, { accelerator: keys.accelerator, onShortcut, onBlur: () => { if (shown) hideKeepingState(); } });
    if (applied === "next_open") {
      shown = true;
      deskNote("Quit Balloon and open it again to finish setting it up.");
    }
    fit(true);
  } catch (e) {
    // The window stays up so the line can be read.
    deskNote(String(e && e.message).startsWith("EBUSY")
      ? `${keys.label} is taken by another app.`
      : desktopLine(e));
    shown = true;
    fit(true);
  }
}

async function use(claude, name) {
  try { return (claude && (await claude.use(name))) || null; } catch { return null; }
}

export function start(claude) {
  root = document.getElementById("panel");
  box = document.getElementById("box");
  appEl = document.getElementById("app");
  window.claude?.hot?.snapshot?.(() => ({ draft: box.value }));
  window.claude?.hot?.ready?.((d) => { box.value = d?.draft ?? ""; });
  // Listen and draw first: a slow capability never leaves a dead bar.
  document.addEventListener("keydown", onKeydown);
  box.addEventListener("input", () => { if (isAppsCommand(box.value)) showApps(); else if (box.value) hideApps(); });
  document.getElementById("spark")?.addEventListener("click", () => { toggleApps(); box.focus(); });
  draw();
  ready = (async () => {
    [sample, mcp] = await Promise.all([use(claude, "sample"), use(claude, "mcp")]);
    if (sample && typeof sample.limits === "function") {
      canSearch = Boolean((await sample.limits().catch(() => null))?.webSearch);
    }
  })();
  return boot(claude);
}
