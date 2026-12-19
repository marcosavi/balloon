import { checkLog, toLogArgs, savedLine, errorLine, httpsLink } from "./rules.js";
import { readPrompt, askTurns } from "./prompts.js";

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
