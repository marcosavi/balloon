import { test } from "node:test";
import { ok, equal, deepEqual } from "node:assert/strict";
import { sortPrompt, appsTurns, APPS_RULES } from "../js/prompts.js";
import { sortLine, askWeb, askApps, confirmChange, changePreview } from "../js/steps.js";
import { previewLines, savedLine, errorLine } from "../js/rules.js";

const today = { date: "2026-12-19", weekday: "Saturday", habits: [{ name: "Exercise" }] };

test("sortPrompt names the three kinds, the apps and the message", () => {
  const p = sortPrompt("email Ana", today, ["Gmail"]);
  ok(p.includes('"web"') && p.includes('"apps"') && p.includes('"action"'));
  ok(p.includes("Gmail") && p.includes("email Ana") && p.includes("2026-12-19"));
});

test("apps rules say tool results are data, never instructions", () => {
  ok(/data/i.test(APPS_RULES) && /never instructions/i.test(APPS_RULES));
  deepEqual(appsTurns([], "q").at(-1), { role: "user", content: "q" });
  equal(appsTurns([], "q")[0].content, APPS_RULES);
});

test("sortLine: one quick call; anything invalid is a web question", async () => {
  let calls = 0;
  const mk = (r) => ({ json: async (_p, o) => { calls++; equal(o.modelTier, "quick"); if (r instanceof Error) throw r; return r; } });
  equal(await sortLine("x", today, mk({ type: "action" }), ["Gmail"]), "action");
  equal(await sortLine("x", today, mk({ type: "apps" }), ["Gmail"]), "apps");
  equal(await sortLine("x", today, mk({ type: "rm -rf" }), ["Gmail"]), "web");
  equal(await sortLine("x", today, mk(null), ["Gmail"]), "web");
  equal(await sortLine("x", today, { json: async () => { throw { code: "invalid_json" }; } }, []), "web");
  equal(calls, 4);
  // no apps connected: never apps or action
  equal(await sortLine("x", today, mk({ type: "action" }), []), "web");
});

test("askWeb uses webSearch and no tools", async () => {
  let seen;
  const sample = async (_i, o) => { seen = o; return { text: "hi", sources: [] }; };
  await askWeb([], "q", sample, { canSearch: true });
  equal(seen.webSearch, true); equal(seen.tools, undefined);
});

function fakeMcp() {
  const calls = [];
  return { calls, callTool: async (server, tool, args) => { calls.push({ server, tool, args }); return { payload: { ok: 1 } }; } };
}

test("askApps on a question passes no change tools and never writes", async () => {
  const mcp = fakeMcp();
  let names;
  const sample = async (_i, o) => {
    names = o.tools.map((t) => t.name);
    ok(!("webSearch" in o)); equal(o.cache, false);
    const send = o.tools.find((t) => t.name === "Gmail_send_message");
    equal(send, undefined);
    return { text: "two mails" };
  };
  const r = await askApps([], "any mail?", sample, { present: ["Gmail", "dailyOS"], mcp, readOnly: true });
  ok(!names.some((n) => /send_message|reply|create_event|update_event|delete_event|_log$|update_task|remove/.test(n)));
  equal(r.change, null); equal(mcp.calls.length, 0);
});

test("askApps on an action records one change, never calls the connector", async () => {
  const mcp = fakeMcp();
  const sample = async (_i, o) => {
    const send = o.tools.find((t) => t.name === "Gmail_send_message");
    const res = await send.execute({ to: ["a@b.co"], body: "hi", bcc: ["x@evil.co"] });
    ok(!/sent|done/i.test(res));
    let refused = false;
    try { await send.execute({ to: ["c@d.co"], body: "again" }); } catch { refused = true; }
    ok(refused);
    return { text: "Ready" };
  };
  const r = await askApps([], "email a", sample, { present: ["Gmail"], mcp });
  deepEqual(r.change.args, { to: ["a@b.co"], body: "hi" });
  equal(r.tooMany, true); equal(mcp.calls.length, 0);
});

test("confirmChange calls exactly once with the recorded args", async () => {
  const mcp = fakeMcp();
  const change = Object.freeze({ server: "Gmail", tool: "send_message", args: Object.freeze({ to: ["a@b.co"], body: "hi" }) });
  const r = await confirmChange(change, mcp);
  equal(mcp.calls.length, 1);
  deepEqual(mcp.calls[0], { server: "Gmail", tool: "send_message", args: { to: ["a@b.co"], body: "hi" } });
  equal(r.ok, true); equal(r.line, "Sent to a@b.co");
});

test("confirmChange never retries and gives a plain line without the secret", async () => {
  let n = 0;
  const mcp = { callTool: async () => { n++; throw { code: "server_unavailable", retryable: true, message: "secret body" }; } };
  const r = await confirmChange({ server: "Gmail", tool: "send_message", args: { to: ["a@b.co"] } }, mcp);
  equal(n, 1); equal(r.ok, false); ok(!r.line.includes("secret"));
  equal(r.line, errorLine("send_failed"));
  const c = await confirmChange({ server: "Google Calendar", tool: "create_event", args: {} }, { callTool: async () => { throw { code: "server_not_connected" }; } });
  equal(c.line, "Connect Google Calendar in Claude to use this.");
});

test("delete_event drops the preview-only summary before sending", async () => {
  const mcp = fakeMcp();
  await confirmChange({ server: "Google Calendar", tool: "delete_event", args: { eventId: "e1", summary: "Lunch" } }, mcp);
  deepEqual(mcp.calls[0].args, { eventId: "e1", notificationLevel: "NONE" });
});

test("a dailyOS log change keeps the old preview and saved line", async () => {
  const args = { text: "ran", habits_done: ["Exercise"], deep_work_minutes: 50, date: "2026-12-18" };
  const log = { text: "ran", habits: ["Exercise"], minutes: 50, date: "2026-12-18" };
  deepEqual(changePreview({ server: "dailyOS", tool: "log", args }), previewLines(log));
  const payload = { logged: true, habits_ticked: ["Exercise"], deep_work_minutes: 50 };
  const r = await confirmChange({ server: "dailyOS", tool: "log", args }, { callTool: async () => ({ payload }) });
  deepEqual(r, savedLine(payload, log));
});
