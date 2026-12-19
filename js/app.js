import { errorLine, keyAction } from "./rules.js";
import { loadToday, readMessage, askQuestion, saveLog } from "./steps.js";
import { render } from "./view.js";

const AUTO_CLOSE_MS = 1000;

const fresh = () => ({
  phase: "idle", history: [], answer: null, pending: null,
  message: "", line: "", note: "", ok: true,
});

let state = fresh();
let sample = null;
let mcp = null;
let canSearch = false;
let today = null;
let todayPromise = null;
let controller = null;
let closeTimer = null;
let noteShown = false;
let box = null;
let root = null;
let appEl = null;

let hideWindow = () => {};
export function setHideWindow(fn) { hideWindow = typeof fn === "function" ? fn : () => {}; }

const handlers = { onConfirm: () => confirm(), onCancel: () => cancel(), onCopy: (btn) => copy(btn) };

function draw() {
  appEl.dataset.phase = state.phase;
  render(root, state, handlers);
}

function ensureToday() {
  if (!todayPromise) {
    const mine = loadToday(mcp).then((t) => { if (todayPromise === mine) today = t; return t; });
    todayPromise = mine;
  }
  return todayPromise;
}

function reset() {
  if (controller) controller.abort();
  controller = null;
  clearTimeout(closeTimer);
  state = fresh();
  today = null;
  todayPromise = null;
  noteShown = false;
  box.value = "";
  draw();
}

export function open() {
  clearTimeout(closeTimer);
  box.focus();
  ensureToday();
}

export function close() {
  reset();
  hideWindow();
}

export function hideKeepingState() {}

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
    const log = await readMessage(message, t, sample, mine.signal);
    if (!current()) return;
    if (log) {
      state = { ...state, phase: "preview", pending: log };
      draw();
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
    const firstOfOpening = state.history.length === 0;
    const history = [...state.history, { role: "user", content: message }, { role: "assistant", content: answer.text }];
    let note = "";
    if (!t && firstOfOpening && !noteShown) { note = errorLine("dailyos"); noteShown = true; }
    state = { ...state, phase: "answer", history, answer, note, line: "" };
    controller = null;
    draw();
  } catch (e) {
    if (!current()) return;
    controller = null;
    failure(e, message);
  }
}

async function confirm() {
  if (state.phase !== "preview") return;
  const log = state.pending;
  const mine = new AbortController();
  controller = mine;
  state = { ...state, phase: "saving" };
  draw();
  const result = await saveLog(log, mcp);
  if (controller !== mine) return;
  controller = null;
  state = { ...state, phase: "saved", line: result.line, ok: result.ok, pending: null };
  draw();
  if (result.ok) closeTimer = setTimeout(close, AUTO_CLOSE_MS);
}

function cancel() {
  if (state.phase !== "preview") return;
  box.value = state.message;
  state = { ...state, phase: "idle", pending: null };
  draw();
  box.focus();
}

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
  const action = keyAction({ key: event.key, metaKey: event.metaKey }, state.phase);
  if (!action) return;
  event.preventDefault();
  if (action === "close") close();
  else if (action === "send") send();
  else if (action === "confirm") confirm();
}

export async function start(claude) {
  root = document.getElementById("panel");
  box = document.getElementById("box");
  appEl = document.getElementById("app");
  const use = async (name) => {
    try { return (claude && (await claude.use(name))) || null; } catch { return null; }
  };
  sample = await use("sample");
  mcp = await use("mcp");
  if (sample && typeof sample.limits === "function") {
    canSearch = Boolean((await sample.limits().catch(() => null))?.webSearch);
  }
  window.claude?.hot?.snapshot?.(() => ({ draft: box.value }));
  window.claude?.hot?.ready?.((d) => { box.value = d?.draft ?? ""; });
  document.addEventListener("keydown", onKeydown);
  draw();
  open();
}
