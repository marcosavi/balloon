import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureOptions, SETUP_OPTIONS, BAR_OPTIONS } from "../js/window.js";

const fake = (applied) => {
  const calls = [];
  return { calls, window: {
    getOptions: async () => ({ options: applied, applied }),
    setOptions: async (o) => { calls.push(o); },
  } };
};

// ensureOptions asks at most once per load, so each case runs in a fresh import.
const fresh = async () => (await import(`../js/window.js?${Math.random()}`)).ensureOptions;

test("setup size is applied when only width and height differ", async () => {
  const d = fake({ width: 800, height: 600 });
  await (await fresh())(d, SETUP_OPTIONS);
  assert.deepEqual(d.calls, [SETUP_OPTIONS]);
});

test("setup rebuilds a window that has the bar options", async () => {
  const d = fake({ ...BAR_OPTIONS });
  await (await fresh())(d, SETUP_OPTIONS);
  assert.equal(d.calls.length, 1);
});

test("equal options are not set again", async () => {
  const d = fake({ ...SETUP_OPTIONS });
  await (await fresh())(d, SETUP_OPTIONS);
  assert.equal(d.calls.length, 0);
});

test("asks at most once per load", async () => {
  const d = fake({ width: 1, height: 1 });
  await ensureOptions(d, SETUP_OPTIONS);
  await ensureOptions(d, SETUP_OPTIONS);
  assert.equal(d.calls.length, 1);
});
