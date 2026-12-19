# Balloon actions: design

## Why

Balloon becomes a way to get things done from any app, not only a way to ask.
You type one line, read a short answer or check a preview, press Confirm, and see a
green check. It stays minimal: one bar, no history, gone with Esc. Claude's own
"Message Claude from anywhere" opens a full chat. Balloon answers in place and leaves.

## Goals

- Answer questions in at most two lines, with where the answer came from (web,
  Gmail, Calendar, dailyOS).
- Do actions in Gmail, Calendar and dailyOS, always through a preview and Confirm.
- Show a green check with a short result ("Sent to Ana", "Event added", "Logged",
  "Card moved", "Deleted"), then fade out by itself.

## Non-goals (first version)

- Other apps (Slack, Drive, tasks).
- Chat history, settings, anything stored.
- Several actions from one line. One line is one action, or one question.

## Anti-goals

- Anything sent, changed or deleted without the person pressing Confirm.
- A bar that grows into a chat window.

## What it can do

| Area     | Questions (answer at once)                      | Actions (preview, then Confirm)               |
|----------|-------------------------------------------------|-----------------------------------------------|
| Web      | anything that needs current facts, with sources | none                                          |
| Gmail    | "any mail from Ana?", "what did the bank say?"  | send an email, reply to a thread              |
| Calendar | "what's my next meeting?", "am I free at 3?"    | add an event, move an event, delete an event  |
| dailyOS  | today, the board, earlier notes (recall)        | log, tick habits, deep work, move or add a card, add to the library, delete (remove) |

## How it works

1. **Sort the line.** A quick Claude call puts the line in one of three groups:
   a web question, a question about the person's own apps, or an action. This is
   needed because web search can't go in the same Claude request as tools.
2. **Web question.** One Claude call with web search, as today.
3. **Own-apps question or action.** One Claude call with tools. Read tools (search
   mail, list events, get_today, recall) run straight away inside the call.
   Change tools (send, create, update, log, update_task, remove) do not run: their
   page function records Claude's chosen arguments and returns "waiting for the
   person to confirm". Claude never gets a "done" from them.
4. **Preview.** Balloon shows the recorded change field by field (To, Subject, Text;
   Title, When; Entry, Habits, Minutes; Card, Column). Edit puts the line back in the
   bar. Cancel drops it.
5. **Confirm.** Only now does Balloon call the change tool itself, once, with the
   arguments shown. Return alone never confirms; Cmd + Return (Ctrl + Enter on
   Windows) or the button does, as today.
6. **Green check.** On success, a green check with the result, fading after about
   two seconds. On failure, the bar stays with a plain line saying what went wrong.
   Nothing is retried by itself, so nothing is sent twice.

A delete shows exactly what will go ("Delete card: Landing page"). Its button says
**Delete**, not Confirm, so it isn't pressed out of habit.

## Setup

The setup list (the `mcp` servers in Balloon's declaration) gains Gmail and Google
Calendar with only the tools above. A person who hasn't connected one of them still
gets the rest. A request that needs it gets one line: "Connect Gmail in Claude to
use this."

## Approaches considered

1. **Grow the Balloon that exists: chosen.** Same bar, same install, Claude picks
   the action. The least new code, and the logging that works stays.
2. A new app beside Balloon: a cleaner start, but logging gets rebuilt and there are
   two installs.
3. Balloon's code decides each action without Claude: predictable, but only fixed
   phrasings work, against "just type it".

## Decided

- The first actions: email, calendar events, and everything dailyOS can do,
  deleting included.
- Every change waits for Confirm; a delete's button says Delete.
- A green check after each finished action.

## Left to the builder

- The wording of each preview field and result line.
- Which Gmail and Calendar tools exactly, from what those connectors offer (check
  each tool's arguments before writing the preview; never guess them).
- The sorting prompt and the model tiers (not `quick` for writing emails).
- How long the green check stays, about two seconds.
- Updating the landing page and README once this works.
