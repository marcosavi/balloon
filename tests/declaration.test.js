import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOOLS } from "../js/actions.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const block = html.match(/<script type="application\/json" id="balloon-capabilities">([\s\S]*?)<\/script>/);

test("index.html declares capabilities as JSON", () => {
  assert.ok(block, "balloon-capabilities block missing");
  const caps = JSON.parse(block[1]);
  assert.deepEqual(caps.sample, { webSearch: true });
  assert.ok(caps.desktop);
});

test("the mcp declaration lists exactly the tools js/actions.js uses", () => {
  const caps = JSON.parse(block[1]);
  const declared = Object.fromEntries(caps.mcp.servers.map((s) => [s.server, [...s.tools].sort()]));
  const used = Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, [...v].sort()]));
  assert.deepEqual(declared, used);
});

test("the README shows the same declaration", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const caps = JSON.parse(block[1]);
  for (const s of caps.mcp.servers) for (const t of s.tools) assert.ok(readme.includes(`"${t}"`), t);
});
