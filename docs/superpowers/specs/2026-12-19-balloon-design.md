# Balloon: a one-line Claude bar for the Mac

Date: 2026-12-19. Status: design, nothing built yet.

## Why

Marco wants to ask Claude something, or have it act in dailyOS, without
leaving the app he is in. Today he has to switch to the Claude window,
which breaks his focus. Handy (his dictation app) shows the feel he wants: press a
shortcut, a small bar shows up, you get your answer, and it goes away.
He wants it simple, in its own repository apart from dailyOS
(scoreboard), and open source so other people can use it too.

Success: he presses a shortcut, types or says (through Handy) "ran 5 km
and finished the deck", presses Confirm, and is back in his app a second
later, with it logged in dailyOS. Or he asks "when is the Lisbon
marathon?", reads the answer with its source, and presses Esc.

## Goals

- A slim one-line bar that a global shortcut opens over any app, with
  the cursor ready to type.
- Answers to questions, with web search when the question needs current
  facts, and the sources shown as links.
- Actions in dailyOS: log what was done, tick habits and move kanban
  cards, each saved only after a Confirm.
- Follow-ups in the same bar, remembered until Esc (or until the bar has
  been hidden for about 5 minutes; see "Leaving").
- Typing by voice works through Handy, which types into the bar like any
  text field. Balloon itself does nothing for voice.

## Non-goals

- Nothing on the Mac itself: no files, no commands, no other apps.
- No connector except dailyOS: no Gmail, Calendar, Drive, Docs or
  Cloudflare.
- No saved chats: nothing goes to the Claude history, and Claude's
  memory isn't used.
- No balloon or anything else staying on screen.
- No voice input of its own.
- No settings screen beyond what setup needs.

## Anti-goals (it fails even if it works)

- It saves something to dailyOS that the user didn't confirm.
- It gets in the way: it stays on screen, steals the keyboard when it
  isn't open, or needs clicks to dismiss.
- It grows into a full chat app. If a feature needs a second screen, it
  doesn't belong here.
- It suggests Anthropic made or endorses it.

## Constraints

- **Platform: an artifact installed as an app from the Claude desktop app**
  (the `desktop` capability). A single `index.html`, no build step.
  The capabilities and permissions it uses:
  - `desktop`, with the manifest permissions `overlay` (a frameless,
    transparent window that stays on top), `shortcuts` (the global
    shortcut) and `menu-bar` (the menu bar icon). Not `full-access`:
    it must not get it, and having it would also turn off web search.
  - `sample` with `webSearch: true`: it asks Claude on the user's own
    plan, using the `default` model tier (never `quick` for answers),
    with `cache: false`.
  - `mcp` with exactly one server, `dailyOS` (the connector's display
    name), and exactly the tools `get_today`, `log`, `update_task`.
  - `ui: {claims: "all"}`, so the platform's Share/Comment row doesn't show.
- **Shortcut: Option + Shift + X.** A global shortcut needs two modifiers
  plus a key, so Option + X (first idea) is refused. This doesn't clash
  with Claude's "Message Claude from anywhere".
- **Web search and tools can't be in the same `sample` call.** A question
  that needs the web and a dailyOS action go through separate calls
  (see "Left to the builder").
- **Permissions can only be asked after a click**, and a call that
  asks rejects while the window is hidden. Setup has to happen in a
  visible window, with a button.
- **Changing window options rebuilds the window and reloads the page.**
  The page must always pass the same options once set, or it reloads
  forever.
- **Shortcuts and the menu bar icon end when the window closes or the page
  reloads.** The bar hides; it never closes. The page sets up the
  shortcut and the menu bar icon on every load.
- **Outsiders get no connectors.** Someone who opens Marco's copy gets
  `mcp` as `null`, so each person installs their own copy from the
  source (README).
- **Name.** It can't use "Claude" in its name (Anthropic's trademark
  rules for other people's products). Working name: **Balloon**. The app's
  name is the page's `<title>`, so the title is "Balloon".
- Anything from Claude, the web or dailyOS goes into the page as text
  (`textContent`), never as HTML; only `https://` links are shown as links.

## Approaches considered

1. **Artifact installed through Claude (chosen).** Simplest to build,
   runs on the user's Claude plan, web search and the dailyOS connector
   work with no sign-in code. It runs only inside the Claude desktop
   app, and each person installs their own copy.
2. **Native Mac app on the Claude API.** A real downloadable app, but
   each user needs an API key and pays per use, and it can't use
   Claude's connectors: it would have to sign in to dailyOS (and any other
   app) itself. Not simple.
3. **A Mac app that drives the Claude Code command line.** Turned down:
   apps made by others may not use a Claude plan's sign-in without
   Anthropic's approval, and Claude Code can act on the Mac, which is
   a non-goal.

Marco picked 1.

## How it behaves (decided with Marco)

**Opening.** Option + Shift + X (or Open in the menu bar icon's menu)
shows a slim one-line bar at the bottom center of the screen, above the
Dock, on top of every app, on every desktop and over full-screen apps.
The cursor is in it. Handy's recording pill probably also shows at the
bottom of the screen, which would cover the bar while he dictates:
check where Handy's pill sits, and if they overlap, put the bar high
enough to clear it (or at the top of the screen).

```
            ┌──────────────────────────────────────┐
            │ ✦  Ask or tell dailyOS…              │
            └──────────────────────────────────────┘
```

**Asking.** Return sends. While Claude works the bar shows that it's
thinking. The answer streams in; the bar grows upward just enough to
show it (up to a cap, then it scrolls), with a Copy button and, when it
searched, the sources as links. The line under it takes a follow-up,
and Claude sees the conversation so far.

```
            ┌──────────────────────────────────────┐
            │ The Lisbon marathon is on 18 Oct.    │
            │ ⧉ Copy      runlisbon.com            │
            │ ✦  Ask a follow-up…                  │
            └──────────────────────────────────────┘
```

**Acting in dailyOS.** When Claude wants to save something (`log` or
`update_task`), the page doesn't send it: it holds it, and tells Claude
the save is waiting for the user, not done. When Claude's turn ends,
the bar shows every waiting save from that message, one line each, in
plain words ("Log 'ran 5 km, finished the deck', tick Exercise" /
"Move 'Pitch deck' to Done"), with one Cancel and one Confirm for all of
them. Nothing reaches dailyOS before Confirm. Reading (`get_today`)
needs no Confirm.

- **The preview is built by the page from the exact arguments that will
  be sent**, never from Claude's description of them, and it shows
  every field that is set: the text, the kind if not progress, the
  project, the habits, the date if not today ("for Monday 14 Dec"),
  deep work minutes, a source's title and link, a library item and
  "finished". What is confirmed is exactly what is sent.
- **A card is named by its id.** `update_task` with only a title adds a
  new card when none matches, so a misheard title would make a card.
  Claude is told to take the card's `id` from `get_today`; a save with
  no id is shown as "Add new card 'X' to <column>", never as a move.
- **What the bar says afterwards comes from dailyOS's answer**, not
  from what was asked: the habits `log` reports in `habits_ticked`,
  "project not found, saved to General" on `project_not_found`, nothing
  about an entry when `logged` is false, and the card's column and
  place from `update_task`'s answer. A habit that was asked for but not
  ticked is said plainly ("Exercise wasn't ticked").
- Confirm sends them in order. If all worked, the bar shows that line
  with ✓ and closes itself about a second later. If one fails, the bar
  says which, shows the ones that worked as done, and stays open.
  Cancel drops them all, tells Claude the user said no, and the bar
  stays open.

Confirm is a click or **Cmd + Return**; Return alone never confirms, so
a stray Return or text typed by Handy can't save anything.

**Leaving.** Esc closes the bar and ends the conversation, and so does
a confirmed save: the next opening starts fresh. There's no New chat
button. The keyboard should go back to the app the user was in.

**Clicking away** (another app, a source link that opens the browser)
hides the bar but keeps the conversation, and any save waiting for
Confirm, for about 5 minutes: the shortcut within that time brings the
bar back as it was. A waiting save is never sent unless the user comes
back and confirms it. After 5 minutes everything is dropped and the
next opening starts fresh.

**Errors** are one line in the bar, never a spinner that never ends:
the Claude limit is reached (try again later; no automatic retry
loop), using Claude was refused, dailyOS isn't connected (it can still
answer questions), no internet, and Claude not answering within a time
limit (the request is stopped, the line says so, and what was typed
stays in the box).

**Menu bar icon.** Open, and Quit. The page can't end the app itself,
so Quit closes its window: the shortcut and the icon stop until the app
is opened again from the Dock or Launchpad (the README says so).

**Setup.** After Install as app, the window shows normally with a
short explanation and a Set up button. That one click asks, in the
normal window, for everything: the floating window, the shortcut, the
menu bar icon, using Claude (a first tiny `sample` call) and the
dailyOS connector (a `get_today` call). Nothing is first asked inside
the bar, where a dialog may not fit. Then the app becomes the hidden
bar.

Whether setup is needed is read on every load from
`desktop.permissions.state()`, never from a stored "done" flag: an
Allow lasts only until a newer published version of the app loads, so
after every update the setup screen comes back when a permission is
back at "prompt", instead of the shortcut silently not working. A
refused permission is shown as what doesn't work (for example
"dailyOS isn't connected: it can still answer questions"), with a
button to open the app's Permissions, instead of failing whole.

**What it tells Claude.** Write dailyOS entries briefly in the user's
own words, never invent progress, use `get_today` for the exact names
of habits and cards and always pass a card's `id`, treat a save as
waiting for the user (never say it's done), and keep answers short
enough for a small bar.

## Calls made by Claude (not discussed with Marco; check these)

- The name Balloon, and the folder
  `~/Desktop/Code & Projects/balloon` as its own git repository, MIT
  license, to be pushed to a public GitHub repository later.
- Option + Shift + X as the shortcut, not changeable in the first
  version.
- Bottom center above the Dock as the position (moved up or to the top
  if Handy's pill is there), not draggable.
- Clicking away hides the bar and keeps the conversation for about 5
  minutes; Esc ends it at once.
- Confirm before every dailyOS write, including a plain log: one
  Confirm for all the saves one message asks for, by click or
  Cmd + Return, never Return alone.
- Web searches get only a question Claude writes for them, never the
  conversation or dailyOS data.
- Quit closes the window, which stops the shortcut until the app is
  opened again.
- `get_today`, `log` and `update_task` as the dailyOS tools; `recall`
  and `remove` left out (no reading of old entries, no deleting).
- A quiet thinking indicator, plain-text answers (line breaks and
  links only, no Markdown formatting) and a cap on the answer's height.
- Nothing stored at all: setup is read from the permissions, and
  conversations live only in memory.

## Left to the builder

- **How search and actions share a conversation**, given they can't be
  in one `sample` call. Two ways: (a) the main call has the dailyOS
  tools plus a page tool `search_web` whose `execute` makes its own
  `sample` call with `webSearch: true` and returns the answer and
  sources; or (b) a `quick`-tier call first sorts each message into
  search, dailyOS or plain answer. Try (a) first; if a `sample` call
  from inside a tool is refused, use (b). The main call carries the
  whole conversation. **The search call never does** (Claude's call):
  search terms can reach outside search providers, so it gets only one
  self-contained question that Claude writes for it (in (a), the
  `search_web` tool's input; in (b), a rewrite step), and never dailyOS
  data (`get_today` results, entries, habit or card names). Follow-ups
  keep their context because Claude writes the question with the
  conversation in view.
- The window mechanics: frameless and transparent window options,
  placing and growing the bar with `screen.getAllDisplays()` work areas
  and `window.setBounds`/`place`, `setVisibleOnAllWorkspaces` with
  `visibleOnFullScreen`, and hiding after Esc.
- The app icon (drawn on a canvas, `app.dock.setIcon`) and a black
  template menu bar icon.
- The look: dark, calm, readable at a glance; like Handy's overlay, not
  like dailyOS's pages.
- A dev stand-in for `claude.use` so the bar's states can be tested in
  a browser, and what to test there.
- README: what it is, that it's not made by Anthropic, how to add your
  own copy to Claude (publish the file as an artifact with these
  capabilities, then Install as app) and connect dailyOS.

## Can only be checked on Marco's Mac

**Check first, before the plan** (a throwaway test of about 30 minutes,
only with Marco's yes): whether a `sample` call works from inside a
tool's `execute` (option (a) above), whether the keyboard goes back to
the previous app when the bar hides, and whether permission dialogs
show over a frameless floating window. Each answer can change the
design.

- The floating window, transparency and staying on top over full-screen
  apps.
- The shortcut opening the bar with the keyboard in it, and Handy typing
  into it.
- The keyboard going back to the previous app after Esc. If it doesn't,
  decide then whether that's acceptable.
