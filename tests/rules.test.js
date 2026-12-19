import test from "node:test";
import { deepEqual, equal } from "node:assert/strict";
import { checkLog, toLogArgs, previewLines, savedLine, errorLine, httpsLink, keyAction } from "../js/rules.js";

const today = { date: "2026-12-19", weekday: "Saturday",
  habits: [{ name: "Exercise", done_today: null }, { name: "Reading", done_today: true }] };

test("checkLog", () => {
  deepEqual(checkLog({ type: "log", text: "  ran 5 km ", habits_done: ["exercise", "Swim", "Exercise"], deep_work_minutes: 80 }, today),
    { text: "ran 5 km", habits: ["Exercise"], minutes: 80, date: null });
  equal(checkLog({ type: "ask" }, today), null);
  equal(checkLog({ type: "log", text: "", habits_done: ["Swim"] }, today), null);
  equal(checkLog("ran 5 km", today), null);
  equal(checkLog({ type: "log", text: "x", deep_work_minutes: 90 }, today).minutes, null);
  equal(checkLog({ type: "log", text: "x", deep_work_minutes: "50" }, today).minutes, 50);
  equal(checkLog({ type: "log", text: "x", date: "2026-12-14" }, today).date, "2026-12-14");
  equal(checkLog({ type: "log", text: "x", date: "2026-11-19" }, today).date, "2026-11-19");
  equal(checkLog({ type: "log", text: "x", date: "2026-11-18" }, today).date, null);
  equal(checkLog({ type: "log", text: "x", date: "2026-12-19" }, today).date, null);
  equal(checkLog({ type: "log", text: "x", date: "2026-12-20" }, today).date, null);
  equal(checkLog({ type: "log", text: "x", date: "14/12" }, today).date, null);
  equal(checkLog({ type: "log", text: "a".repeat(2500) }, today).text.length, 2000);
  equal(checkLog({ type: "log", text: "", deep_work_minutes: 80 }, today), null);
  deepEqual(checkLog({ type: "log", text: "", habits_done: ["Exercise"], deep_work_minutes: 80 }, today),
    { text: "", habits: ["Exercise"], minutes: null, date: null });
});

test("toLogArgs", () => {
  deepEqual(toLogArgs({ text: "ran", habits: ["Exercise"], minutes: 80, date: null }),
    { text: "ran", habits_done: ["Exercise"], deep_work_minutes: 80 });
  deepEqual(toLogArgs({ text: "", habits: ["Exercise"], minutes: null, date: "2026-12-14" }),
    { habits_done: ["Exercise"], date: "2026-12-14" });
});

test("previewLines", () => {
  deepEqual(previewLines({ text: "ran 5 km", habits: ["Exercise", "Reading"], minutes: 80, date: "2026-12-14" }),
    [["Log", "ran 5 km"], ["Tick", "Exercise, Reading"], ["Deep work", "80 min"], ["Day", "Monday 14 Dec"]]);
  deepEqual(previewLines({ text: "", habits: ["Exercise"], minutes: null, date: null }), [["Tick", "Exercise"]]);
});

test("savedLine", () => {
  const log = { text: "ran 5 km", habits: ["Exercise"], minutes: 80, date: null };
  deepEqual(savedLine({ logged: true, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 80, habits_not_found: [] }, log),
    { line: "Logged · ticked Exercise · 80 min deep work", ok: true });
  deepEqual(savedLine({ logged: false, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 0, habits_not_found: [] },
    { text: "", habits: ["Exercise"], minutes: null, date: null }), { line: "Ticked Exercise", ok: true });
  deepEqual(savedLine({ logged: true, habits_ticked: [], habits_ticked_count: 0, deep_work_minutes: 80, habits_not_found: ["Exercise"] }, log),
    { line: "Logged · Exercise wasn't ticked · 80 min deep work", ok: false });
  deepEqual(savedLine({ logged: true, habits_ticked_count: 1, deep_work_minutes: 80, habits_not_found: [] }, log),
    { line: "Logged · ticked 1 habit · 80 min deep work", ok: true });
  deepEqual(savedLine({ logged: true, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 0, habits_not_found: [] }, log),
    { line: "Logged · ticked Exercise · deep work wasn't saved", ok: false });
  deepEqual(savedLine({ logged: false, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 80, habits_not_found: [] }, log),
    { line: "Entry wasn't saved · ticked Exercise · 80 min deep work", ok: false });
});

test("errorLine", () => {
  equal(errorLine("rate_limited"), "Claude limit reached. Try again later.");
  for (const c of ["not_granted", "sampling_disabled", "not_declared", "capability_disabled"])
    equal(errorLine(c), "Balloon isn't allowed to use Claude.");
  equal(errorLine("refused"), "Claude declined that one.");
  equal(errorLine("session_expired"), "Sign in to Claude again.");
  equal(errorLine("offline"), "You're offline.");
  equal(errorLine("dailyos"), "dailyOS isn't connected. Asking still works.");
  equal(errorLine("save_failed"), "Couldn't save to dailyOS. Check it before trying again.");
  equal(errorLine("anything_else"), "Couldn't reach Claude. Try again.");
});

test("httpsLink", () => {
  equal(httpsLink("https://runlisbon.com/x"), "https://runlisbon.com/x");
  equal(httpsLink("http://runlisbon.com"), null);
  equal(httpsLink("javascript:alert(1)"), null);
  equal(httpsLink(42), null);
});

test("keyAction", () => {
  const k = (key, metaKey = false) => ({ key, metaKey });
  for (const p of ["idle", "answer", "error"]) equal(keyAction(k("Enter"), p), "send");
  equal(keyAction(k("Enter"), "thinking"), null);
  equal(keyAction(k("Enter"), "preview"), null);
  equal(keyAction(k("Enter", true), "preview"), "confirm");
  equal(keyAction(k("Enter", true), "saving"), null);
  equal(keyAction(k("Enter", true), "idle"), null);
  equal(keyAction(k("Escape"), "thinking"), "close");
  equal(keyAction(k("Escape"), "saving"), null);
  for (const p of ["idle", "answer", "error", "preview", "saved"]) equal(keyAction(k("Escape"), p), "close");
});

test("a log dailyOS can't take says nothing was logged", async () => {
  const { errorLine } = await import("../js/rules.js");
  equal(errorLine("dailyos_log"), "Couldn't reach dailyOS, so nothing was logged. Try again.");
});

test("opening the bar again starts a new chat, unless a change is still being sent", async () => {
  const { startsFresh } = await import("../js/rules.js");
  for (const phase of ["idle", "thinking", "answer", "preview", "saved", "error"]) equal(startsFresh(phase), true, phase);
  equal(startsFresh("saving"), false);
});

test("the apps row shows each app Balloon can use, on or off", async () => {
  const { connectorChips } = await import("../js/rules.js");
  deepEqual(connectorChips(["Gmail", "dailyOS"]), [
    { label: "Gmail", on: true },
    { label: "Calendar", on: false },
    { label: "dailyOS", on: true },
  ]);
  deepEqual(connectorChips([]).map((c) => c.on), [false, false, false]);
});

test("a lone slash opens the apps row and is never sent", async () => {
  const { isAppsCommand } = await import("../js/rules.js");
  equal(isAppsCommand("/"), true);
  equal(isAppsCommand(" / "), true);
  equal(isAppsCommand("/ what's next"), false);
  equal(isAppsCommand("a/b"), false);
});
