import { test } from "node:test";
import { ok, equal, deepEqual, rejects } from "node:assert/strict";
import { ASK_RULES, MAX_TURNS, readPrompt, askTurns } from "../js/prompts.js";
import { loadToday, readMessage, askQuestion, saveLog } from "../js/steps.js";
import { toLogArgs, savedLine, errorLine } from "../js/rules.js";

const today = {
  date: "2026-12-19", weekday: "Saturday",
  habits: [{ name: "Exercise", done_today: false }, { name: "Reading", done_today: null }],
};

test("readPrompt carries the message, the day and the habits", () => {
  const p = readPrompt("ran 5 km", today);
  ok(p.includes("ran 5 km") && p.includes("2026-12-19") && p.includes("Saturday"));
  ok(p.includes("Exercise") && p.includes("Reading"));
  ok(p.includes('"type": "ask"') && p.includes('"type": "log"'));
});

test("askTurns keeps the rules and the last turns", () => {
  const h = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "t" + i }));
  const t = askTurns(h, "when is the marathon?");
  deepEqual(t[0], { role: "user", content: ASK_RULES });
  deepEqual(t.at(-1), { role: "user", content: "when is the marathon?" });
  equal(t.length, 1 + MAX_TURNS + 1);
  ok(askTurns([], "q").every((x) => x.content.length > 0));
});

test("loadToday", async () => {
  equal(await loadToday(null), null);
  equal(await loadToday({ callTool: async () => { throw { code: "server_not_connected" }; } }), null);
  const calls = [];
  const mcp = { callTool: async (...a) => { calls.push(a); return { payload: today }; } };
  deepEqual(await loadToday(mcp), today);
  deepEqual(calls, [["dailyOS", "get_today", {}]]);
});

function fakeJson(result) {
  const f = async (input, options) => {
    f.calls.push({ input, options });
    if (result && result.reject) throw result.reject;
    return result;
  };
  f.calls = [];
  f.json = f;
  return f;
}

test("readMessage", async () => {
  const none = fakeJson({ type: "ask" });
  equal(await readMessage("hi", null, none, undefined), null);
  equal(none.calls.length, 0);

  const ctl = new AbortController();
  const s = fakeJson({ type: "log", text: "ran 5 km", habits_done: ["Exercise"] });
  deepEqual(await readMessage("ran 5 km", today, s, ctl.signal),
    { text: "ran 5 km", habits: ["Exercise"], minutes: null, date: null });
  equal(s.calls.length, 1);
  deepEqual(s.calls[0].options, { modelTier: "quick", cache: false, signal: ctl.signal });

  equal(await readMessage("q?", today, fakeJson({ type: "ask" })), null);
  equal(await readMessage("x", today, fakeJson({ reject: { code: "invalid_json", message: "m" } })), null);
  const lim = { code: "rate_limited", message: "m" };
  await rejects(readMessage("x", today, fakeJson({ reject: lim })), (e) => e === lim);
});

test("askQuestion", async () => {
  const make = (res) => { const f = async (i, o) => { f.calls.push({ i, o }); return res; }; f.calls = []; return f; };
  const ctl = new AbortController();
  const onText = () => {};
  const s = make({ text: "18 Oct.", sources: [{ url: "https://a.com", title: "A" }, { url: "http://b.com", title: "B" }] });
  const r = await askQuestion([], "when?", s, { canSearch: true, onText, signal: ctl.signal });
  deepEqual(r, { text: "18 Oct.", sources: [{ url: "https://a.com", title: "A" }] });
  deepEqual({ ...s.calls[0].o, onText: typeof s.calls[0].o.onText }, { cache: false, webSearch: true, onText: "function", signal: ctl.signal });
  deepEqual(s.calls[0].i, askTurns([], "when?"));

  const s2 = make({ text: "x" });
  const r2 = await askQuestion([], "q", s2, { canSearch: false, onText, signal: ctl.signal });
  deepEqual(r2, { text: "x", sources: [] });
  ok(!("webSearch" in s2.calls[0].o));
  ok(!("modelTier" in s2.calls[0].o));
});

test("askQuestion hands the page the whole text, whichever form onText is called in", async () => {
  const sample = async (i, o) => {
    o.onText({ text: "Hel", delta: "Hel" });
    o.onText({ text: "Hello", delta: "lo" });
    o.onText("Hello!");
    return { text: "Hello!" };
  };
  const seen = [];
  await askQuestion([], "hi", sample, { canSearch: false, onText: (t) => seen.push(t) });
  deepEqual(seen, ["Hel", "Hello", "Hello!"]);
  await askQuestion([], "hi", async () => ({ text: "x" }), { canSearch: false });
});

test("saveLog", async () => {
  const log = { text: "ran", habits: ["Exercise"], minutes: null, date: null };
  const calls = [];
  const payload = { logged: true, habits_ticked: ["Exercise"] };
  const mcp = { callTool: async (...a) => { calls.push(a); return { payload }; } };
  deepEqual(await saveLog(log, mcp), savedLine(payload, log));
  deepEqual(calls, [["dailyOS", "log", toLogArgs(log)]]);

  const bad = { callTool: async () => { throw { code: "upstream_error" }; } };
  deepEqual(await saveLog(log, bad), { line: errorLine("save_failed"), ok: false });
});

test("the stand-in today has the Mac's date and weekday and no habits", async () => {
  const { standInToday } = await import("../js/steps.js");
  deepEqual(standInToday(new Date(2026, 11, 19, 9)), { date: "2026-12-19", weekday: "Saturday", habits: [] });
});

test("without dailyOS the quick read still spots a log", async () => {
  const { standInToday, readMessage } = await import("../js/steps.js");
  const sample = { json: async () => ({ type: "log", text: "Study cognitive psychology" }) };
  const log = await readMessage("Study cognitive psychology", standInToday(), sample);
  equal(log.text, "Study cognitive psychology");
  deepEqual(log.habits, []);
});
