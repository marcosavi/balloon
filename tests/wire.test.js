import test from "node:test";
import { equal, deepEqual } from "node:assert/strict";
import { keyAction, oneShot, confirmText, presentServers, SAVED_FADE_MS } from "../js/rules.js";

test("Return alone never confirms; mod+Return does; a repeat is ignored", () => {
  equal(keyAction({ key: "Enter" }, "preview"), null);
  equal(keyAction({ key: "Enter", metaKey: true }, "preview"), "confirm");
  equal(keyAction({ key: "Enter", metaKey: true, repeat: true }, "preview"), null);
  equal(keyAction({ key: "Enter", metaKey: true }, "saving"), null);
});

test("oneShot runs once even on a double press", async () => {
  let calls = 0;
  const go = oneShot(async () => { calls++; return "x"; });
  const [a, b] = await Promise.all([go(), go()]);
  await go();
  equal(calls, 1); equal(a, "x"); equal(b, undefined);
});

test("a delete's button reads Delete", () => {
  equal(confirmText({ server: "Google Calendar", tool: "delete_event" }, "⌘↩"), "Delete ⌘↩");
  equal(confirmText({ server: "dailyOS", tool: "remove" }, "⌘↩"), "Delete ⌘↩");
  equal(confirmText({ server: "Gmail", tool: "send_message" }, "Ctrl+Enter"), "Confirm Ctrl+Enter");
});

test("presentServers keeps connected known connectors only", () => {
  deepEqual(presentServers({ servers: [
    { server: "Gmail", authStatus: "connected" }, { server: "Google Calendar", authStatus: "needs_reauth" },
    { server: "dailyOS", authStatus: "unknown" }, { server: "Other", authStatus: "connected" }] }), ["Gmail", "dailyOS"]);
  deepEqual(presentServers({ servers: [{ server: "dailyOS", authStatus: "needs_reauth" }] }), []);
  deepEqual(presentServers(null), []);
});

test("the green check fades after about 2 s", () => { equal(SAVED_FADE_MS, 2000); });

test("errorLine has a fixed line for two changes in one line", async () => {
  const { errorLine } = await import("../js/rules.js");
  equal(errorLine("one_action"), "One action per line. Nothing was done.");
});
