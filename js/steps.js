import { checkLog, toLogArgs, savedLine, errorLine, httpsLink } from "./rules.js";
import { readPrompt, askTurns, sortPrompt, appsTurns, SORT_KINDS } from "./prompts.js";
import { buildTools, makeRecorder, previewFields, resultLine } from "./actions.js";
import { previewLines } from "./rules.js";

const SERVER = "dailyOS";

export async function loadToday(mcp) {
  if (!mcp) return null;
  try {
    const { payload } = await mcp.callTool(SERVER, "get_today", {});
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

// Today's date and weekday from the computer, with no habits: enough for the quick
// read to tell a log from a question when dailyOS can't be reached.
export function standInToday(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const weekday = now.toLocaleDateString("en-US", { weekday: "long" });
  return { date, weekday, habits: [] };
}

export async function readMessage(message, today, sample, signal) {
  if (!today) return null;
  try {
    const raw = await sample.json(readPrompt(message, today), { modelTier: "quick", cache: false, signal });
    return checkLog(raw, today);
  } catch (e) {
    if (e && e.code === "invalid_json") return null;
    throw e;
  }
}

export async function askQuestion(history, message, sample, { canSearch, onText, signal }) {
  // The platform calls onText({text, delta}); the page wants the whole text.
  const wrapped = typeof onText === "function"
    ? (u) => onText(typeof u === "string" ? u : u && typeof u.text === "string" ? u.text : "")
    : undefined;
  const options = { cache: false, signal };
  if (wrapped) options.onText = wrapped;
  if (canSearch) options.webSearch = true;
  const res = await sample(askTurns(history, message), options);
  const sources = (res.sources || [])
    .filter((s) => httpsLink(s.url))
    .map((s) => ({ url: s.url, title: s.title }));
  return { text: res.text, sources };
}

export async function saveLog(log, mcp) {
  try {
    const { payload } = await mcp.callTool(SERVER, "log", toLogArgs(log));
    return savedLine(payload || {}, log);
  } catch {
    return { line: errorLine("save_failed"), ok: false };
  }
}

// One quick call sorts a line. Anything unexpected is a web question, which can change nothing.
export async function sortLine(message, today, sample, present, signal) {
  if (!present.length) return "web";
  try {
    const raw = await sample.json(sortPrompt(message, today, present), { modelTier: "quick", cache: false, signal });
    return raw && SORT_KINDS.includes(raw.type) ? raw.type : "web";
  } catch (e) {
    if (e && e.code === "invalid_json") return "web";
    throw e;
  }
}

export function askWeb(history, message, sample, options) {
  return askQuestion(history, message, sample, options);
}

// A question (readOnly) gets read tools only; an action may record one change, never send it.
export async function askApps(history, message, sample, { present, mcp, readOnly = false, onText, signal, today = null }) {
  const recorder = makeRecorder({ today, checkLog, toLogArgs });
  const tools = buildTools(present, recorder, mcp, { readOnly })
    .map(({ name, description, inputSchema, execute }) => ({ name, description, inputSchema, execute }));
  const options = { cache: false, signal, tools };
  if (typeof onText === "function") options.onText = (u) => onText(u && typeof u.text === "string" ? u.text : "");
  const res = await sample(appsTurns(history, message), options);
  return { text: res.text, change: readOnly ? null : recorder.pending(), tooMany: recorder.tooMany() };
}

const toLog = (a) => ({ text: a.text || "", habits: a.habits_done || [], minutes: a.deep_work_minutes || null, date: a.date || null });

export function changePreview(change) {
  return change.server === "dailyOS" && change.tool === "log" ? previewLines(toLog(change.args)) : previewFields(change);
}

const FAILED = { Gmail: "send_failed", "Google Calendar": "calendar_failed", dailyOS: "save_failed" };
const MISSING = new Set(["server_not_connected", "server_not_found", "needs_reauth", "not_in_manifest"]);

// Sends the recorded change once. Never retried here: a failure is a line, and the person retypes.
export async function confirmChange(change, mcp) {
  const args = structuredClone(change.args);
  if (change.tool === "delete_event") delete args.summary;
  // Calendar would email every guest by default; the preview doesn't ask about that.
  if (change.server === "Google Calendar" && (change.tool === "update_event" || change.tool === "delete_event")) args.notificationLevel = "NONE";
  try {
    const { payload } = await mcp.callTool(change.server, change.tool, args);
    if (change.server === "dailyOS" && change.tool === "log") return savedLine(payload || {}, toLog(change.args));
    return { line: resultLine(change), ok: true };
  } catch (e) {
    if (e && MISSING.has(e.code)) return { line: `Connect ${change.server} in Claude to use this.`, ok: false };
    return { line: errorLine(FAILED[change.server] || "save_failed"), ok: false };
  }
}
