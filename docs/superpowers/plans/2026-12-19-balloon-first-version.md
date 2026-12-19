# Balloon First Version Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-line bar, opened by Option + Shift + X over any Mac app, that logs to dailyOS after a Confirm or answers a question with web search, built as a Claude artifact installed as an app.

**Architecture:** Plain ES modules, no build. Pure rules (`js/rules.js`, `js/prompts.js`) and the two Claude steps (`js/steps.js`, dependencies passed in) are tested with `node --test`. The page (`js/view.js`, `js/app.js`) and the window wiring (`js/window.js`) are checked in a browser against a fake `claude.use` (`dev.html`), then once on the Mac.

**Tech Stack:** HTML, CSS, JavaScript modules; the artifact capabilities `desktop`, `sample`, `mcp`, `ui`; Node 25's built-in test runner (dev only).

**Spec:** `docs/superpowers/specs/2026-12-19-balloon-design.md` and `docs/adr/0001-simple-first-version.md`. Read both.

## Global Constraints

- Repository: `~/Desktop/Code & Projects/balloon`, branch `main`. Commit messages carry no Claude co-author or footer lines.
- Never `full-access`. Manifest permissions exactly `["overlay", "shortcuts"]`.
- Declared capabilities exactly: `{desktop: {}, sample: {webSearch: true}, mcp: {servers: [{server: "dailyOS", tools: ["get_today", "log"]}]}, ui: {claims: "all"}}`.
- The only dailyOS write is `log`, called only from Confirm, with exactly the arguments the preview showed.
- Shortcut accelerator: `"Alt+Shift+X"`. Confirm: a click or Cmd + Return. Return alone never confirms.
- The quick read: `modelTier: "quick"`, `cache: false`. The answer: `modelTier` left at default, `cache: false`, `webSearch: true` only when `(await sample.limits()).webSearch`.
- The search call never carries dailyOS data or logs.
- Everything from Claude, the web or dailyOS goes into the DOM with `textContent`; links only through `httpsLink`.
- Nothing stored: no `localStorage`, no `db`. Setup is read from `desktop.permissions.state()` on every load.
- No page-side timeout on `sample` calls; Esc aborts a running call.
- Page `<title>`: `Balloon`. A `<meta name="claude:search">` right after it.
- Before writing pages, read `guide` topic `pages` and `describe_capabilities` with `types: true` for `desktop`, `sample` and `mcp`.

## Review Focus

- Confirm pressed twice (double click, or Cmd + Return held) must save once: `keyAction` returns null while saving (test in Task 1).
- Return while a preview is showing (or Handy pressing Return after its paste) must neither confirm nor send: `keyAction` (test in Task 1).
- Return while thinking must not start a second call: `keyAction` (test in Task 1).
- dailyOS not connected (`get_today` fails): every message goes straight to an answer, with no read call (test in Task 2).
- Esc during a running call: the call is aborted and its late result never renders (dev check in Task 3).

## Files

| File | Responsibility | Published |
|------|----------------|-----------|
| `package.json` | `{"type": "module", "private": true, "scripts": {"test": "node --test tests/"}}` | no |
| `js/rules.js` | pure checks and wording: log checking, preview, saved line, error copy, links, keys | yes |
| `js/prompts.js` | the read prompt and the answer turns | yes |
| `js/steps.js` | `loadToday`, `readMessage`, `askQuestion`, `saveLog` (capabilities passed in) | yes |
| `js/view.js` | `render(root, state)`: builds the bar's DOM from state | yes |
| `js/app.js` | state, events, keyboard; boots setup or bar | yes |
| `js/window.js` | desktop wiring: setup, window options, placement, shortcut, icon | yes |
| `css/bar.css` | the look | yes |
| `index.html` | shell, manifest tag, loads `css/bar.css` and `js/app.js` | yes |
| `dev.html`, `dev/fake-claude.js` | browser stand-in with switchable fake answers | no |
| `tests/*.test.js` | node tests | no |
| `README.md`, `LICENSE` (MIT) | open-source docs | no (repo only) |

Shared shapes (used across tasks):

```js
// Today: what get_today returns (only these fields are used)
// { date: "YYYY-MM-DD", weekday: "Saturday", habits: [{ name: "Exercise", done_today: true|false|null }] }
// Log: what the page previews and sends
// { text: string, habits: string[], minutes: 50 | 80 | null, date: "YYYY-MM-DD" | null }
// Turn: { role: "user" | "assistant", content: string }
```

---

### Task 1: Rules

**Files:**
- Create: `package.json`, `js/rules.js`, `tests/rules.test.js`, `.gitignore` (`node_modules/`, `.DS_Store`)

**Interfaces:**
- Produces (all exported from `js/rules.js`):
  - `MAX_TEXT = 2000`, `DAYS_BACK = 30`
  - `checkLog(raw: unknown, today: Today) -> Log | null`
  - `toLogArgs(log: Log) -> {text?, habits_done?, deep_work_minutes?, date?}` (empty fields left out)
  - `previewLines(log: Log) -> Array<[label: string, value: string]>`
  - `savedLine(answer: object, log: Log) -> {line: string, ok: boolean}`
  - `errorLine(code: string) -> string`
  - `httpsLink(url: unknown) -> string | null`
  - `keyAction(key: {key: string, metaKey: boolean}, phase: string) -> "send" | "confirm" | "close" | null`

- [ ] **Step 1: Write the failing tests** in `tests/rules.test.js` (`node:test`, `node:assert/strict`), with

```js
const today = { date: "2026-12-19", weekday: "Saturday",
  habits: [{ name: "Exercise", done_today: null }, { name: "Reading", done_today: true }] };

// checkLog
deepEqual(checkLog({ type: "log", text: "  ran 5 km ", habits_done: ["exercise", "Swim", "Exercise"], deep_work_minutes: 80 }, today),
  { text: "ran 5 km", habits: ["Exercise"], minutes: 80, date: null });
equal(checkLog({ type: "ask" }, today), null);
equal(checkLog({ type: "log", text: "", habits_done: ["Swim"] }, today), null);   // nothing left
equal(checkLog("ran 5 km", today), null);
equal(checkLog({ type: "log", text: "x", deep_work_minutes: 90 }, today).minutes, null);
equal(checkLog({ type: "log", text: "x", deep_work_minutes: "50" }, today).minutes, 50);
equal(checkLog({ type: "log", text: "x", date: "2026-12-14" }, today).date, "2026-12-14");
equal(checkLog({ type: "log", text: "x", date: "2026-11-19" }, today).date, "2026-11-19"); // 30 days back
equal(checkLog({ type: "log", text: "x", date: "2026-11-18" }, today).date, null);       // 31
equal(checkLog({ type: "log", text: "x", date: "2026-12-19" }, today).date, null);       // today
equal(checkLog({ type: "log", text: "x", date: "2026-12-20" }, today).date, null);       // future
equal(checkLog({ type: "log", text: "x", date: "14/12" }, today).date, null);
equal(checkLog({ type: "log", text: "a".repeat(2500) }, today).text.length, 2000);

// toLogArgs
deepEqual(toLogArgs({ text: "ran", habits: ["Exercise"], minutes: 80, date: null }),
  { text: "ran", habits_done: ["Exercise"], deep_work_minutes: 80 });
deepEqual(toLogArgs({ text: "", habits: ["Exercise"], minutes: null, date: "2026-12-14" }),
  { habits_done: ["Exercise"], date: "2026-12-14" });

// previewLines
deepEqual(previewLines({ text: "ran 5 km", habits: ["Exercise", "Reading"], minutes: 80, date: "2026-12-14" }),
  [["Log", "ran 5 km"], ["Tick", "Exercise, Reading"], ["Deep work", "80 min"], ["Day", "Monday 14 Dec"]]);
deepEqual(previewLines({ text: "", habits: ["Exercise"], minutes: null, date: null }), [["Tick", "Exercise"]]);

// savedLine
const log = { text: "ran 5 km", habits: ["Exercise"], minutes: 80, date: null };
deepEqual(savedLine({ logged: true, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 80, habits_not_found: [] }, log),
  { line: "Logged · ticked Exercise · 80 min deep work", ok: true });
deepEqual(savedLine({ logged: false, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 0, habits_not_found: [] },
  { text: "", habits: ["Exercise"], minutes: null, date: null }), { line: "Ticked Exercise", ok: true });
deepEqual(savedLine({ logged: true, habits_ticked: [], habits_ticked_count: 0, deep_work_minutes: 80, habits_not_found: ["Exercise"] }, log),
  { line: "Logged · Exercise wasn't ticked · 80 min deep work", ok: false });
deepEqual(savedLine({ logged: true, habits_ticked_count: 1, deep_work_minutes: 80, habits_not_found: [] }, log),
  { line: "Logged · ticked 1 habit · 80 min deep work", ok: true });           // no habits_ticked without read
deepEqual(savedLine({ logged: true, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 0, habits_not_found: [] }, log),
  { line: "Logged · ticked Exercise · deep work wasn't saved", ok: false });
deepEqual(savedLine({ logged: false, habits_ticked: ["Exercise"], habits_ticked_count: 1, deep_work_minutes: 80, habits_not_found: [] }, log),
  { line: "Entry wasn't saved · ticked Exercise · 80 min deep work", ok: false });

// errorLine
equal(errorLine("rate_limited"), "Claude limit reached. Try again later.");
equal(errorLine("not_granted"), "Balloon isn't allowed to use Claude.");      // also sampling_disabled, not_declared, capability_disabled
equal(errorLine("refused"), "Claude declined that one.");
equal(errorLine("session_expired"), "Sign in to Claude again.");
equal(errorLine("offline"), "You're offline.");
equal(errorLine("dailyos"), "dailyOS isn't connected. Asking still works.");
equal(errorLine("save_failed"), "Couldn't save to dailyOS. Check it before trying again.");
equal(errorLine("anything_else"), "Couldn't reach Claude. Try again.");

// httpsLink
equal(httpsLink("https://runlisbon.com/x"), "https://runlisbon.com/x");
equal(httpsLink("http://runlisbon.com"), null);
equal(httpsLink("javascript:alert(1)"), null);
equal(httpsLink(42), null);

// keyAction (phases: idle, thinking, answer, preview, saving, saved, error)
equal(keyAction({ key: "Enter", metaKey: false }, "idle"), "send");
equal(keyAction({ key: "Enter", metaKey: false }, "answer"), "send");
equal(keyAction({ key: "Enter", metaKey: false }, "error"), "send");
equal(keyAction({ key: "Enter", metaKey: false }, "thinking"), null);
equal(keyAction({ key: "Enter", metaKey: false }, "preview"), null);
equal(keyAction({ key: "Enter", metaKey: true }, "preview"), "confirm");
equal(keyAction({ key: "Enter", metaKey: true }, "saving"), null);
equal(keyAction({ key: "Enter", metaKey: true }, "idle"), null);
equal(keyAction({ key: "Escape", metaKey: false }, "thinking"), "close");
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, `js/rules.js` not found.

- [ ] **Step 3: Implement `js/rules.js`.** Habit names match the board's case-insensitively and come back in the board's spelling, deduplicated. Dates: valid `YYYY-MM-DD`, compared as strings against today and today minus `DAYS_BACK`, computed with `Date.UTC`. Minutes: `Number(x)` is 50 or 80, else null. Text: `String`, trimmed, cut at `MAX_TEXT`. `previewLines`' day: `toLocaleDateString("en-GB", {weekday: "long", day: "numeric", month: "short", timeZone: "UTC"})` of `Date.UTC(y, m-1, d)`, commas removed. `savedLine`'s parts in order: entry (`Logged` / `Entry wasn't saved`, only when `log.text`), habits (names from `habits_ticked` plus "`X` wasn't ticked" for asked names not in it; without `habits_ticked`, "ticked N habit(s)" and ok only if N equals the asked count), deep work (only when `log.minutes`); joined with " · ", first letter capitalized. `errorLine` maps `sampling_disabled`, `not_declared`, `capability_disabled` like `not_granted`.

- [ ] **Step 4: Run `npm test`.** Expected: all pass.

- [ ] **Step 5: Commit** `package.json .gitignore js/rules.js tests/rules.test.js`: "Rules for checking, showing and reporting a log".

### Task 2: The two Claude steps

**Files:**
- Create: `js/prompts.js`, `js/steps.js`, `tests/steps.test.js`

**Interfaces:**
- Consumes: `checkLog`, `toLogArgs`, `savedLine`, `errorLine`, `httpsLink` from Task 1.
- Produces:
  - `js/prompts.js`: `ASK_RULES: string`, `MAX_TURNS = 10`, `readPrompt(message: string, today: Today) -> string`, `askTurns(history: Turn[], message: string) -> Turn[]`
  - `js/steps.js`:
    - `loadToday(mcp) -> Promise<Today | null>`
    - `readMessage(message, today, sample, signal) -> Promise<Log | null>`
    - `askQuestion(history, message, sample, {canSearch, onText, signal}) -> Promise<{text: string, sources: {url: string, title: string}[]}>`
    - `saveLog(log, mcp) -> Promise<{line: string, ok: boolean}>`
  - `mcp` is the namespace from `claude.use("mcp")`: `mcp.callTool(server, tool, input)` resolving `{payload}` (confirm the exact call shape in the `mcp` types before writing; the fakes follow it). `sample` is the function from `claude.use("sample")`, with `sample.json`.

- [ ] **Step 1: Write the failing tests** in `tests/steps.test.js`, using hand-made fakes that record their calls:

```js
// readPrompt
const p = readPrompt("ran 5 km", today);
ok(p.includes("ran 5 km") && p.includes("2026-12-19") && p.includes("Saturday"));
ok(p.includes("Exercise") && p.includes("Reading"));
ok(p.includes('"type": "ask"') && p.includes('"type": "log"'));

// askTurns
const h = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "t" + i }));
const t = askTurns(h, "when is the marathon?");
deepEqual(t[0], { role: "user", content: ASK_RULES });
deepEqual(t.at(-1), { role: "user", content: "when is the marathon?" });
equal(t.length, 1 + MAX_TURNS + 1);                 // oldest turns dropped, rules kept
ok(askTurns([], "q").every(x => x.content.length > 0));

// loadToday
equal(await loadToday(null), null);
equal(await loadToday({ callTool: async () => { throw { code: "server_not_connected" }; } }), null);
deepEqual(await loadToday({ callTool: async (s, n, i) => ({ payload: today }) }), today);   // called with ("dailyOS", "get_today", {})

// readMessage
// - today null: returns null and sample.json is never called
// - calls sample.json once with options { modelTier: "quick", cache: false, signal }
// - fake returns { type: "log", text: "ran 5 km", habits_done: ["Exercise"] } -> { text: "ran 5 km", habits: ["Exercise"], minutes: null, date: null }
// - fake rejects { code: "invalid_json" } -> null
// - fake rejects { code: "rate_limited" } -> rejects with the same object

// askQuestion
// - canSearch true: options include webSearch: true, cache: false, onText, signal; canSearch false: no webSearch key
// - fake resolves { text: "18 Oct.", sources: [{ url: "https://a.com", title: "A" }, { url: "http://b.com", title: "B" }] }
//   -> { text: "18 Oct.", sources: [{ url: "https://a.com", title: "A" }] }
// - fake resolves { text: "x" } with no sources -> sources: []

// saveLog
// - calls callTool("dailyOS", "log", toLogArgs(log)) exactly once and returns savedLine(payload, log)
// - callTool rejects -> { line: errorLine("save_failed"), ok: false }
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `js/prompts.js`.** `ASK_RULES` is exactly: "You answer in a small one-line bar on a Mac. Answer briefly: one sentence or a few short lines, plain text, no Markdown, no headings. Search the web only when the question needs current facts." `readPrompt` says: decide whether the message reports something the user did (log) or is a question (ask); reply with only `{"type": "ask"}` or `{"type": "log", "text": ..., "habits_done": [...], "deep_work_minutes": 50|80, "date": "YYYY-MM-DD"}`, leaving out fields that don't apply; text briefly in the user's own words, never invented; only habits from the listed names that the message clearly completes; minutes only for a deep work session, 50 or 80, whichever is closer; date only for an earlier day the user named, at most 30 days back; then today's date, weekday, the habit names one per line, and the message. `askTurns` keeps the last `MAX_TURNS` of history.

- [ ] **Step 4: Implement `js/steps.js`** as the interfaces and tests say. `readMessage` is the only place that turns `invalid_json` into "not a log".

- [ ] **Step 5: Run `npm test`.** Expected: all pass.

- [ ] **Step 6: Commit** `js/prompts.js js/steps.js tests/steps.test.js`: "The quick read and the answer".

### Task 3: The bar in a browser

**Files:**
- Create: `index.html`, `css/bar.css`, `js/view.js`, `js/app.js`, `dev.html`, `dev/fake-claude.js`, `.claude/launch.json`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `js/view.js`: `render(root: HTMLElement, state: State, handlers: {onConfirm, onCancel, onCopy}) -> void` and `contentHeight(root) -> number`
  - `js/app.js`: `start(claude: {use(name): Promise<any>}) -> Promise<void>`; `index.html` calls `start(window.claude)`, `dev.html` calls it with the fake
  - `State = {phase: "idle"|"thinking"|"answer"|"preview"|"saving"|"saved"|"error", history: Turn[], answer: {text, sources} | null, pending: Log | null, message: string, line: string}`
  - `app.js` exports for Task 4: `open()` (show, focus the box, start `loadToday` if not loaded this opening), `close()` (abort the running call, clear state, hide), `hideKeepingState()`

- [ ] **Step 1: Write `index.html`**: `<!DOCTYPE html>`, viewport meta, `<title>Balloon</title>`, `<meta name="claude:search" content="A one-line bar that floats over other Mac apps. Type or dictate a question and read a short answer with its sources, or tell it what you did and confirm a log in dailyOS. Like a small command bar or launcher.">`, the manifest tag `<script type="application/json" id="claude-artifacts-manifest">{"permissions": ["overlay", "shortcuts"]}</script>`, `<link rel="stylesheet" href="css/bar.css">`, `<main id="app"></main>`, and a module script that imports `start` and calls `start(window.claude)`.

- [ ] **Step 2: Write `dev/fake-claude.js` and `dev.html`.** The fake's `use` returns `sample` (with `json` and `limits` → `{webSearch: true}`), `mcp` and `desktop: null`; a small panel in `dev.html` picks what they do: read → ask / log / invalid_json / rate_limited; answer → short / long (40 lines) / with sources / slow (3 s, streaming) / refused; `get_today` → today / fails; `log` → all ticked / Exercise not ticked / fails. Every fake call is logged to the panel.

- [ ] **Step 3: Write `js/view.js`, `js/app.js`, `css/bar.css`.** Behavior as the spec's "What the first version does": the input placeholder "Ask, or tell dailyOS what you did"; Return/Cmd + Return/Esc through `keyAction`; "Thinking…" from the call until the first `onText`; the answer streams with Copy (`navigator.clipboard.writeText`, from the click) and source links (`<a href>` from `httpsLink`, `title` as text, falling back to the host); the preview lists `previewLines` with Cancel and "Confirm ⌘↩" (both disabled while saving); a saved `ok` line closes after 1000 ms, a not-ok line stays; Cancel puts the message back in the box; a running call has its own `AbortController`, and a result whose controller isn't the current one is dropped; `navigator.onLine === false` shows `errorLine("offline")` without calling; when `loadToday` gave null, the bar shows `errorLine("dailyos")` under the first answer of an opening. Answer cap: `max-height` 360 px, then it scrolls. Dark, calm, rounded bar on a transparent page; no theme switch; follows `prefers-reduced-motion`.

- [ ] **Step 4: Check it in the browser.** The browser pane can't read `~/Desktop`: copy the repo to the session scratchpad, add a `.claude/launch.json` entry there that runs `python3 -m http.server 8765` in that copy, open `http://localhost:8765/dev.html` with `preview_start`, and go through every fake setting. Expected: each state looks right, Copy works, links open, Return never confirms, a double Confirm logs once (the panel shows one `log` call), Esc during "slow" stops it and nothing appears afterwards, no console errors.

- [ ] **Step 5: Commit** the Task 3 files: "The bar, tested against a fake Claude".

### Task 4: The window on the Mac

**Files:**
- Create: `js/window.js`
- Modify: `js/app.js`, `dev/fake-claude.js` (a fake `desktop` that logs calls)

**Interfaces:**
- Consumes: `open`, `close`, `hideKeepingState` and `contentHeight` from Task 3; `loadToday` from Task 2.
- Produces (`js/window.js`):
  - `BAR = {width: 560, height: 56, maxHeight: 420, bottomGap: 96}` (bottomGap tuned on the Mac to clear Handy's pill)
  - `BAR_OPTIONS = {frame: false, transparent: true, alwaysOnTop: true, hasShadow: false, resizable: false, width: 560, height: 56}`
  - `SETUP_OPTIONS = {width: 480, height: 360}`
  - `needsSetup(desktop) -> Promise<boolean>` (overlay or shortcuts not `"granted"`)
  - `ensureOptions(desktop, want) -> Promise<void>` (compares `getOptions().applied` first; calls `setOptions` only when different, so the page never reloads in a loop)
  - `runSetup(desktop, sample, mcp) -> Promise<{claude: boolean, dailyos: boolean}>` (from the Set up click: `permissions.request(["overlay", "shortcuts"])`, then `sample("Reply with the word OK.", {modelTier: "quick", cache: false})`, then `loadToday(mcp)`)
  - `startBar(desktop, {onShortcut, onBlur}) -> Promise<void>` (BAR_OPTIONS, `setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true})`, `globalShortcut.register("Alt+Shift+X", onShortcut)`, window `blur` → `onBlur`, then `hide()`)
  - `fitBar(desktop, height) -> Promise<void>` (main display's work area, centered, `bottomGap` above its bottom, height clamped to `[BAR.height, BAR.maxHeight]`, growing upward, via `setBounds`)
  - `setIcon(desktop) -> Promise<void>` (256 px canvas, `app.dock.setIcon`)

- [ ] **Step 1: Implement `js/window.js` and wire it into `start()`.** Without `desktop?.window` (artifact panel, browser): the install offer from `desktop.d.ts` (Install as app / Open app / the one-line "works only in its desktop app" note). With it and `needsSetup`: `SETUP_OPTIONS`, a short explanation, a Set up button calling `runSetup` and then `location.reload()`, and a line per refusal (with a button calling `permissions.manage()` when one is `"denied"`). Otherwise: `startBar` with `onShortcut` toggling `open()`/`hideKeepingState()` (only Esc and a save end the conversation) and `onBlur` calling `hideKeepingState()`; `fitBar` after every render. Every desktop call is caught and turned into a line, never a crash.

- [ ] **Step 2: Check it in the browser** with the fake desktop: the setup screen with each permission state, the Set up flow, and that `fitBar` and `ensureOptions` are called with the values above (fake log). Expected: no console errors; `setOptions` called at most once per load.

- [ ] **Step 3: Run `npm test`.** Expected: all pass.

- [ ] **Step 4: Commit** `js/window.js js/app.js dev/fake-claude.js`: "Floating window, shortcut and setup".

### Task 5: Publish, install and docs

**Files:**
- Create: `README.md`, `LICENSE` (MIT, "Marco Casagrande")

- [ ] **Step 1: Publish** with `publish_files`: title `Balloon`, icon `chat`, files `index.html`, `css/bar.css`, `js/rules.js`, `js/prompts.js`, `js/steps.js`, `js/view.js`, `js/app.js`, `js/window.js` (nothing from `dev/`, `tests/`, `docs/`). Then `declare_capabilities` with the declaration in Global Constraints. Write the slug into `README.md`'s maintainer note.

- [ ] **Step 2: Ask Marco to install and test it on the Mac:** Install as app, Set up, then the checks the spec lists (floating over full-screen apps, the shortcut opening with the keyboard in the box, Handy typing into it, where Handy's pill sits against `bottomGap`, the keyboard going back to his app after Esc, one real log confirmed and seen in dailyOS, one question with sources). Fix what he reports in one round, republishing as few times as possible (each version asks for the permissions again).

- [ ] **Step 3: Write `README.md`:** what Balloon is, that it isn't made or endorsed by Anthropic, what it can and can't do, how to add your own copy (ask Claude to publish these files as an artifact with the declared capabilities, then Install as app, then connect dailyOS from Claude's directory), the shortcut, how Quit works (closing the window ends the shortcut), and `npm test` / `dev.html` for development.

- [ ] **Step 4: Commit** `README.md LICENSE` and any fixes: "README, license and fixes from the first run". Don't push: Marco says when it goes to GitHub.
