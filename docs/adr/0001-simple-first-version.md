# ADR-0001: A first version with two fixed steps and no tool loop

**Status:** Proposed
**Date:** 2026-12-19
**Deciders:** Marco Casagrande

## Context

Balloon is a one-line bar that answers questions (with web search) and
logs to dailyOS after a Confirm. It's an artifact installed as an app
from the Claude desktop app, so it can only use what the platform
offers:

- `sample` asks Claude. It can take web search **or** page tools in one
  call, never both, and has no memory between calls.
- `mcp` calls the dailyOS connector.
- The floating window and shortcut come from `desktop`; every new
  published version asks for the permissions again, so each round of
  fixes on the Mac costs a setup.

Marco wants the first version quick to build, reliable and small. The
earlier design let Claude call dailyOS tools itself, with web search
as a tool that made its own `sample` call, and had cards, a menu bar
icon, many log fields and a timer for keeping a hidden conversation.

## Decision

Each message goes through two fixed steps run by the page: a quick
read that returns either "this is a question" or the fields of one
`log` call, which the page checks, previews and sends on Confirm; and,
for questions only, a web-search answer. Claude never calls tools. The first version logs only text,
habits, deep work minutes and a date, and leaves out cards, the menu
bar icon and reading dailyOS.

## Options considered

### Option A: Claude calls tools (the earlier design)

| Dimension | Assessment |
|-----------|------------|
| Complexity | High: a tool loop, saves held as "waiting", Claude told they aren't done, a nested `sample` call for search |
| Reliability | Unknown: a `sample` call inside a tool may be refused; Claude may say "logged" before Confirm |
| Speed to build | Slow: needs a test on the Mac before planning |
| Flexibility | High: any mix of questions and actions in one message |

**Pros:** handles "ran 5 km, and when is the marathon?" in one go.
**Cons:** the riskiest parts are the ones only the Mac can test; more
states to get wrong around Confirm.

### Option B: Two fixed steps, no tool loop (chosen)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low: at most two `sample` calls per message, with plain inputs and outputs |
| Reliability | High: every piece is documented platform use; the page alone decides what is sent |
| Speed to build | Fast: no test needed before the plan; all logic testable in a browser stand-in |
| Flexibility | Lower: one kind of thing per message |

**Pros:** what is confirmed is exactly the checked JSON the page sends;
no search call ever carries dailyOS data; nothing depends on unknown
platform behavior.
**Cons:** a message that both logs and asks does only one; the quick
read can pick wrong (a log read as a question just gets an answer, and
he can say "log it"; a question read as a log leaves nothing that
passes the checks, or shows a preview he cancels).

### Option C: The user picks the mode (e.g. a prefix or a key)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Lowest |
| Reliability | High |
| Speed to build | Fastest |
| Flexibility | Low, and it adds a thing to remember |

**Pros:** no reading step. **Cons:** breaks the "just say it" feel he
wants from Handy.

## Trade-off analysis

B gives up handling two things in one message to remove every unknown
that could stall the build, and makes the Confirm guarantee easy to
check: the preview, the check and the call all come from one JSON
object the page owns. C would be simpler still, but it costs the
natural feel that is the reason for the app. The quick read costs
about a second; a log needs no other call before its preview.

## Consequences

- Easier: building and testing almost all of it in a browser before
  one publish; checking that nothing unconfirmed is saved.
- Harder: mixed messages; later features that need Claude to read
  dailyOS mid-answer.
- To revisit: cards (`update_task`), kind/project/source on logs,
  reading dailyOS, the menu bar icon, and Option A once the platform's
  behavior is known.

## Action items

1. [ ] Build `index.html` and the `dev.html` stand-in; check every state in a browser.
2. [ ] Publish, declare the capabilities, Install as app, one round of fixes on the Mac.
3. [ ] Write the README (not made by Anthropic; how to add your own copy).
4. [ ] Push to a public GitHub repository when Marco says so.
