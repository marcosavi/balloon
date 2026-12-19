import test from "node:test";
import { deepEqual, equal, ok } from "node:assert/strict";
import { buildTools, makeRecorder, previewFields, resultLine, isDelete, WAITING, CHANGE_TOOLS } from "../js/actions.js";

function spyMcp() {
  const calls = [];
  return { calls, callTool: async (server, tool, input) => { calls.push({ server, tool, input }); return { payload: { ok: true } }; } };
}

test("catalog only holds tools of connectors that are present", () => {
  const names = buildTools(["dailyOS"], makeRecorder(), spyMcp()).map(t => t.name);
  ok(names.includes("dailyOS_get_today"));
  ok(names.includes("dailyOS_log"));
  ok(!names.some(n => n.startsWith("Gmail") || n.startsWith("Google")));
  equal(buildTools([], makeRecorder(), spyMcp()).length, 0);
});

test("readOnly catalog holds no change tools", () => {
  const tools = buildTools(["Gmail", "Google Calendar", "dailyOS"], makeRecorder(), spyMcp(), { readOnly: true });
  ok(tools.length > 0);
  for (const t of tools) ok(!t.change, t.name);
  for (const t of tools) for (const c of Object.values(CHANGE_TOOLS).flat()) ok(!t.name.endsWith("_" + c), t.name);
});

test("tool names and descriptions fit the sample limits", () => {
  for (const t of buildTools(["Gmail", "Google Calendar", "dailyOS"], makeRecorder(), spyMcp())) {
    ok(/^[A-Za-z0-9_-]{1,128}$/.test(t.name), t.name);
    ok(t.description && t.description.length <= 1024);
    equal(t.inputSchema.type, "object");
  }
});

test("a read runs at once", async () => {
  const mcp = spyMcp();
  const t = buildTools(["Gmail"], makeRecorder(), mcp).find(t => t.name === "Gmail_search_threads");
  deepEqual(await t.execute({ query: "from:ana" }, {}), { ok: true });
  deepEqual(mcp.calls, [{ server: "Gmail", tool: "search_threads", input: { query: "from:ana" } }]);
});

test("a change only records and never calls the connector", async () => {
  const mcp = spyMcp(); const rec = makeRecorder();
  const t = buildTools(["Gmail"], rec, mcp).find(t => t.name === "Gmail_send_message");
  const out = await t.execute({ to: ["ana@x.com"], subject: "Hi", body: "Hello", evil: 1 }, {});
  equal(out, WAITING);
  ok(!/sent|done/i.test(out));
  equal(mcp.calls.length, 0);
  deepEqual(rec.pending(), { server: "Gmail", tool: "send_message", args: { to: ["ana@x.com"], subject: "Hi", body: "Hello" } });
  ok(Object.isFrozen(rec.pending()) && Object.isFrozen(rec.pending().args));
});

test("a second change in one turn is refused", async () => {
  const rec = makeRecorder();
  const tools = buildTools(["dailyOS"], rec, spyMcp());
  await tools.find(t => t.name === "dailyOS_log").execute({ text: "ran" }, {});
  await tools.find(t => t.name === "dailyOS_remove").execute({ kind: "card", id: 3 }, {}).then(
    () => { throw new Error("should throw"); }, e => ok(/one action/i.test(e.message)));
  equal(rec.tooMany(), true);
  equal(rec.pending().tool, "log");
});

test("previewFields", () => {
  deepEqual(previewFields({ server: "Gmail", tool: "send_message", args: { to: ["ana@x.com", "bo@x.com"], subject: "Hi", body: "Hello" } }),
    [["Recipients", "2"], ["To", "ana@x.com, bo@x.com"], ["Subject", "Hi"], ["Text", "Hello"]]);
  deepEqual(previewFields({ server: "Google Calendar", tool: "create_event", args: { summary: "Lunch", startTime: "2026-12-20T12:00:00", endTime: "2026-12-20T13:00:00" } }),
    [["Title", "Lunch"], ["When", "2026-12-20 12:00 to 13:00"]]);
  deepEqual(previewFields({ server: "dailyOS", tool: "log", args: { text: "ran", habits_done: ["Exercise"], deep_work_minutes: 80 } }),
    [["Entry", "ran"], ["Habits", "Exercise"], ["Minutes", "80"]]);
  deepEqual(previewFields({ server: "dailyOS", tool: "update_task", args: { title: "Landing page", status: "done" } }),
    [["Card", "Landing page"], ["Column", "Done"]]);
  deepEqual(previewFields({ server: "dailyOS", tool: "remove", args: { kind: "card", title: "Landing page" } }),
    [["Delete card", "Landing page"]]);
  const long = previewFields({ server: "Gmail", tool: "send_message", args: { to: ["a@x.com"], body: "a".repeat(500) } })
    .find(f => f[0] === "Text")[1];
  ok(long.length <= 120 && long.endsWith("…"));
});

test("resultLine", () => {
  equal(resultLine({ server: "Gmail", tool: "send_message", args: { to: ["ana@x.com"] } }), "Sent to ana@x.com");
  equal(resultLine({ server: "Gmail", tool: "send_message", args: { to: ["a@x.com", "b@x.com"] } }), "Sent to a@x.com and 1 more");
  equal(resultLine({ server: "Google Calendar", tool: "create_event", args: {} }), "Event added");
  equal(resultLine({ server: "dailyOS", tool: "log", args: {} }), "Logged");
  equal(resultLine({ server: "dailyOS", tool: "update_task", args: {} }), "Card moved");
  equal(resultLine({ server: "dailyOS", tool: "remove", args: {} }), "Deleted");
  equal(resultLine({ server: "Google Calendar", tool: "delete_event", args: {} }), "Deleted");
});

test("isDelete", () => {
  equal(isDelete({ server: "dailyOS", tool: "remove" }), true);
  equal(isDelete({ server: "Google Calendar", tool: "delete_event" }), true);
  equal(isDelete({ server: "Gmail", tool: "send_message" }), false);
  equal(isDelete(null), false);
});

// Safety review fixes
import { MAX_RECIPIENTS } from "../js/actions.js";
import { checkLog, toLogArgs, keyAction, keyFromEvent } from "../js/rules.js";

function readsThen(payloads) {
  const mcp = { callTool: async (server, tool) => ({ payload: payloads[`${server}/${tool}`] }) };
  const rec = makeRecorder();
  const tools = buildTools(["Gmail", "Google Calendar", "dailyOS"], rec, mcp);
  const run = (name, input) => tools.find(t => t.name === name).execute(input, {});
  return { rec, run };
}
const fails = async (p) => { try { await p; return false; } catch { return true; } };

test("held Cmd+Return never confirms", () => {
  equal(keyAction(keyFromEvent({ key: "Enter", metaKey: true, repeat: true }), "preview"), null);
  equal(keyAction(keyFromEvent({ key: "Enter", ctrlKey: true }), "preview"), "confirm");
});

test("delete_event shows the event that was read, not Claude's name", async () => {
  const { rec, run } = readsThen({ "Google Calendar/list_events": { events: [{ id: "E2", summary: "Board meeting", start: { dateTime: "2026-12-20T10:00:00" } }] } });
  await run("Calendar_list_events", {});
  await run("Calendar_delete_event", { eventId: "E2", summary: "Dentist" });
  const rows = previewFields(rec.pending());
  deepEqual(rows, [["Delete event", "Board meeting, 2026-12-20 10:00"]]);
  equal(rec.pending().args.summary, undefined);
});

test("delete_event of an event not read this turn is refused", async () => {
  const { rec, run } = readsThen({});
  ok(await fails(run("Calendar_delete_event", { eventId: "E9" })));
  equal(rec.pending(), null);
});

test("update_event shows the current event and a rename row", async () => {
  const { rec, run } = readsThen({ "Google Calendar/search_events": [{ id: "E1", summary: "Lunch", start: "2026-12-20T12:00:00" }] });
  await run("Calendar_search_events", { query: "lunch" });
  await run("Calendar_update_event", { eventId: "E1", summary: "X", startTime: "2026-12-21T13:00:00" });
  const rows = previewFields(rec.pending());
  deepEqual(rows[0], ["Event", "Lunch, 2026-12-20 12:00"]);
  deepEqual(rows[1], ["Rename to", "X"]);
});

test("reply shows sender and subject from get_thread, else refused", async () => {
  const { rec, run } = readsThen({ "Gmail/get_thread": { messages: [{ id: "M1", from: "ana@x.com", subject: "Plans" }] } });
  ok(await fails(run("Gmail_reply", { messageId: "M2", body: "Hi" })));
  await run("Gmail_get_thread", { threadId: "T" });
  await run("Gmail_reply", { messageId: "M1", body: "Hi" });
  deepEqual(previewFields(rec.pending())[0], ["Reply to", "ana@x.com — Plans"]);
});

test("a dailyOS id wins over a title, and the preview shows the id", async () => {
  const { rec, run } = readsThen({});
  await run("dailyOS_remove", { kind: "card", id: 7, title: "Groceries" });
  equal(rec.pending().args.title, undefined);
  deepEqual(previewFields(rec.pending()), [["Delete card", "#7"]]);
});

test("too many recipients, a long body, no address or no text are refused", async () => {
  const many = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, i) => `a${i}@x.com`);
  for (const input of [{ to: many, body: "Hi" }, { to: ["a@x.com"], body: "x".repeat(10 * 1024 + 1) }, { to: [], body: "Hi" }, { to: ["a@x.com"] }]) {
    const { rec, run } = readsThen({});
    ok(await fails(run("Gmail_send_message", input)));
    equal(rec.pending(), null);
  }
});

test("an askApps log is checked like the quick path", async () => {
  const today = { date: "2026-12-19", habits: [{ name: "Run" }] };
  const rec = makeRecorder({ today, checkLog, toLogArgs });
  const t = buildTools(["dailyOS"], rec, spyMcp()).find(t => t.name === "dailyOS_log");
  await t.execute({ text: "ran", habits_done: ["run", "Fly"], date: "2026-10-01", deep_work_minutes: 50 }, {});
  deepEqual(rec.pending().args, { text: "ran", habits_done: ["Run"], deep_work_minutes: 50 });
  const rec2 = makeRecorder({ today, checkLog, toLogArgs });
  const t2 = buildTools(["dailyOS"], rec2, spyMcp()).find(t => t.name === "dailyOS_log");
  ok(await fails(t2.execute({ habits_done: ["Fly"] }, {})));
});
