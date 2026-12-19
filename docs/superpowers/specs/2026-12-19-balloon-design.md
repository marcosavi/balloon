# Balloon: a one-line Claude bar for the Mac (first version)

Date: 2026-12-19. Status: the first version is built and in testing on the Mac.
The build choices are recorded in `docs/adr/0001-simple-first-version.md`.

## Why

Marco wants to ask Claude something, or log something in dailyOS,
without leaving the app he is in. Today he has to switch to the Claude
window, which breaks his focus. Handy (his dictation app) shows the
feel he wants: press a shortcut, a small bar shows up, you're done, it
goes away. He wants it simple, in its own repository apart from dailyOS
(scoreboard), open source, and this first version **quick to build,
reliable and as small as it can be**.

Success: he presses the shortcut, types or says (through Handy) "ran
5 km, 80 minutes on the deck", presses Confirm, and is back in his app a
second later with it logged and Exercise ticked. Or he asks "when is
the Lisbon marathon?", reads the answer with its source, and presses
Esc.

## What the first version does

1. **Control + Option + X** shows a slim one-line bar at the bottom center
   of the main screen, on top of every app, with the cursor in it.
   Pressing it again, or Esc, hides it.
2. **Asking**: Return sends. Claude answers, searching the web when the
   question needs current facts. The answer streams into the bar, which
   grows upward to fit (up to a cap, then it scrolls), with a Copy
   button and the sources as links. Follow-up questions see the earlier
   ones.
3. **Logging to dailyOS**: when the message says what he did, the bar
   shows exactly what will be saved, every field on its own line, with
   Cancel and Confirm (a click or Cmd + Return; Return alone never
   confirms). Confirm saves it, shows what dailyOS says it saved ("Logged
   · ticked Exercise · 80 min deep work ✓"), and the bar hides itself a
   second later.
4. **Esc** hides the bar and ends the conversation; the next opening
   starts fresh. Clicking away only hides it: the shortcut brings it back
   as it was.
5. **Setup**: the first time (and again after an update, when the
   platform asks again), the window shows normally with one Set up
   button that asks for every permission. Then it becomes the hidden
   bar.

```
            ┌──────────────────────────────────────┐
            │ ✦  Ask, or tell dailyOS what you did │
            └──────────────────────────────────────┘

            ┌──────────────────────────────────────┐
            │ Log  ran 5 km, 80 minutes on the deck│
            │ Tick Exercise                        │
            │ Deep work  80 min                    │
            │                  [Cancel] [Confirm ⌘↩]│
            └──────────────────────────────────────┘
```

## Not in the first version (later, if it earns it)

- Moving or adding kanban cards (`update_task`). It's the riskiest save:
  a title that doesn't match makes a new card.
- Reading dailyOS in answers ("what did I do today?"), `recall`, and
  deleting anything (`remove`).
- A log's kind, project, source link or library item. The first version
  logs a progress entry to General with habits, deep work minutes and a
  date; everything else waits.
- The menu bar icon (one fewer permission; the Dock tile opens the
  window).
- Anything on the Mac itself, any other connector, saved chats, a
  balloon that stays on screen, its own voice input, settings, a
  changeable shortcut or position, more than the main screen.

## Anti-goals (it fails even if it works)

- It saves something to dailyOS that he didn't confirm, or shows as
  saved something that wasn't.
- It gets in the way: stays on screen, takes the keyboard when it isn't
  open, or needs clicks to dismiss.
- It grows into a full chat app.
- It suggests Anthropic made or endorses it.

## How it works

**Platform.** A small artifact (`index.html`, one stylesheet and a few
plain JavaScript modules, published from files) installed as an app from
the Claude desktop app. No build step, no stored data (conversations
live in memory). Capabilities:

- `desktop` with the manifest permissions `overlay` and `shortcuts`
  only. Never `full-access` (it would also switch off web search).
- `sample` with `webSearch: true`, `cache: false`.
- `mcp` with one server, `dailyOS`, and two tools: `get_today`, `log`.
- `ui: {claims: "all"}`.

**Every message takes the same two steps, with no tool-calling loop**
(see the ADR for why):

1. **Read** (`modelTier: "quick"`, `sample.json`, about a second): the
   page has called `get_today` once when the bar opened. Claude gets the
   message plus today's date, weekday and habit names, and returns
   either `{"type": "ask"}` or `{"type": "log", text, habits_done,
   deep_work_minutes, date}` (text in his own words, briefly; only
   habits that clearly match; minutes 50 or 80 or none; date only if he
   named an earlier day, at most 30 days back). The page checks the JSON
   (habit names must be in today's list, minutes 50/80, date in range)
   and drops what doesn't fit; if nothing is left to log, the message is
   treated as a question. It then shows the preview **built from that
   checked JSON**, which is exactly the `log` call Confirm will make.
   Confirm calls `log` through `mcp`. The line after it comes from
   `log`'s answer (`habits_ticked`, `logged`), never from what was
   asked; a habit asked for but not ticked is said plainly. The quick
   model is enough here because the page checks every field and he
   confirms what is shown.
2. **Ask** (`modelTier: "default"`, `webSearch: true`): Claude gets
   the earlier questions and answers of this opening (not the logs and
   no dailyOS data), with an instruction to answer briefly. Claude
   decides whether to search; sources are shown as links. This model
   thinks before it writes, so an answer can take several seconds; the
   bar says "Thinking…" until the first words arrive.

**Instructions to Claude** (in each call, since `sample` has no memory):
the user's own words, never invent progress, keep answers short enough
for a small bar.

**Window.** Frameless, transparent, always on top, on every desktop and
over full-screen apps (`setVisibleOnAllWorkspaces` with
`visibleOnFullScreen`). Bottom center of the main screen's work area,
placed with `setBounds`, grown upward as the answer grows. The window
options are set once and always the same (changing them reloads the
page). The bar hides and never closes, since closing would end the
shortcut. The shortcut and window are set up on every load.

**Setup.** On every load, `desktop.permissions.state()` decides: if
`overlay` or `shortcuts` isn't granted, show the normal window with a
Set up button. That one click asks for both, makes a tiny `sample` call
(Claude's consent) and a `get_today` call (dailyOS's consent), all in
the normal window. Never a stored "done" flag: an Allow lasts only
until a new version is published.

**Errors** are one line in the bar: Claude limit reached, Claude
refused, dailyOS not connected (asking still works), offline, or Claude
couldn't be reached (what he typed stays in the box). No automatic
retries. Nothing spins forever: the platform itself ends an over-long
call (it advises against a page-side timer, which would also count the
time spent on a consent dialog), and Esc stops a running call.

**Safety.** Everything from Claude, the web or dailyOS goes in as text
(`textContent`), only `https://` links are links, and the only
dailyOS write is a `log` call after Confirm.

**Name.** Balloon (it can't use "Claude"; README says it isn't made by
Anthropic). MIT license.

## Building it quickly and reliably

- **Develop against a stand-in first.** A `dev.html` in the repo (never
  published) loads `index.html`'s code with a fake `claude.use` that
  returns canned answers for `sample`, `get_today` and `log`, including
  failures. Every state (setup, empty, thinking, answer, preview,
  saved, each error) is built and checked in a browser this way.
  Publishing resets the permissions, so publish rarely.
- **The rules in small pure functions** (`checkLog(json, today)`,
  `previewLines(log)`, `savedLine(answer)`), tested with `node --test`.
- **Then one publish, Install as app, and one round of fixes on the
  Mac** for what only the Mac shows: the floating window, the shortcut,
  Handy typing into the bar, where Handy's pill sits, and whether the
  keyboard goes back to his app after Esc.

## Calls made by Claude (check these)

- Cutting cards, menu bar icon, project/kind/source and reading dailyOS
  from the first version.
- Two fixed steps per message (a quick read, then an answer only for
  questions) instead of letting Claude call tools.
- Bottom center of the main screen; Control + Option + X; no page-side
  time limit.
- Clicking away keeps the conversation with no time limit; only Esc or
  a save ends it.
- The name Balloon; `~/Desktop/Code & Projects/balloon`; MIT.
