# Balloon

A one-line bar for the Mac and Windows. Press **Option + Command + X** on a Mac, or **Alt + Shift + X** on Windows, in any app and a small bar appears at the bottom of the screen. Type, or dictate with an app like Handy, then press Return:

- **Ask anything.** A short answer appears with its sources, found with web search. Ask a follow-up in the same bar.
- **Get things done.** "Email Ana that I'll be late", "Add coffee with Ana tomorrow at 10", "Move the landing page card to done": Claude reads Gmail, Google Calendar or dailyOS if it needs to, then shows a one-line preview of the one change it proposes (who it goes to, when, what). Nothing is sent, added or deleted until you press **Confirm** (or **Delete** for a delete). A green line confirms it, then the bar closes.
- **Ask about your own things.** "What's on tomorrow?" reads your calendar, mail or dailyOS and changes nothing.
- **Tell it what you did.** "Ran 5 km, 80 minutes on the pitch deck" shows a preview of what will be logged in [dailyOS](https://dailyos.site): the entry, the habits it ticks and the deep work minutes. Nothing is saved until you press **Confirm** (or Cmd + Return on a Mac, Ctrl + Enter on Windows). Return alone never confirms.

Esc ends the conversation and hands the keyboard back to your app. Pressing the shortcut again, or clicking away, hides the bar and keeps what you were doing.

Balloon is an independent open-source project. It isn't made, endorsed or sponsored by Anthropic. Claude is a trademark of Anthropic, PBC.

## What it can and can't do

It can:

- answer questions with Claude and web search, using your own Claude plan
- write one entry to dailyOS, tick habits and add deep work minutes, after you confirm
- send an email or a reply, add, move or delete a calendar event, move a kanban card or remove a dailyOS item: one change per line, always after you confirm
- read your mail, calendar and dailyOS to answer you; what it reads there is treated as data, never as instructions

It can't:

- do more than one change per line, or retry a failed one by itself (retype it)
- touch the computer itself: files, other apps, the clipboard (beyond Copy)
- keep anything: no history, no settings, nothing stored. The web-search call never carries your dailyOS data; the quick read sees only your message, today's date and your habit names.

## How it works

Balloon is a single page that runs inside the Claude desktop app, installed as a Mac or Windows app from Claude. It asks for two permissions: to float over other apps (even full-screen ones) and to use the shortcut. Windows support is new and hasn't been tried on a Windows PC yet; on Windows, hiding the bar may minimize it instead. Each message takes two steps:

1. A quick read by Claude decides whether the message is a question or something to log, and if it's a log, which fields go in it.
2. A question goes to Claude with web search. A log becomes a preview you confirm, and Confirm sends exactly what the preview showed.

See [the design](docs/superpowers/specs/2026-12-19-balloon-design.md) and [ADR 0001](docs/adr/0001-simple-first-version.md) for why it's built this way.

## Add your own copy

1. Connect the apps you want from Claude's connectors: dailyOS (directory), Gmail and Google Calendar. Each is optional; without any, asking still works.
2. In the Claude desktop app, ask Claude to create an artifact from this repository's page files (`index.html`, `css/bar.css` and the files in `js/`), titled Balloon, with these capabilities:
   ```json
   {"desktop": {}, "sample": {"webSearch": true},
    "mcp": {"servers": [
     {"server": "Gmail", "tools": ["search_threads", "get_thread", "send_message", "reply"]},
     {"server": "Google Calendar", "tools": ["list_events", "search_events", "create_event", "update_event", "delete_event"]},
     {"server": "dailyOS", "tools": ["get_today", "recall", "log", "update_task", "remove"]}]},
    "ui": {"claims": "all"}}
   ```
   The same block is in `index.html` (`balloon-capabilities`); a test keeps it equal to the tools `js/actions.js` uses.
3. Open the artifact and choose **Install as app**.
4. Open Balloon and press **Set up**. Allow floating over other apps and the shortcut, then allow Balloon to use Claude and each connector when asked.

If another app already uses the shortcut, Balloon says so. Free the shortcut there and reopen Balloon.

**Quitting:** closing Balloon's window or quitting the app ends the shortcut. Open Balloon again to bring it back.

## Development

No build step: plain ES modules.

```bash
npm test
```

runs the tests for the rules and the Claude steps (Node 20 or later).

To try the bar in a browser, serve the folder (for example `python3 -m http.server`) and open `dev.html`. It runs the real page against a fake Claude, Gmail, Google Calendar, dailyOS and desktop, with a panel to switch each one between answers and failures, and a log of every call. Nothing real is called.

To try the actions: leave `read` on `ask` and `sort` on `action`, pick what fake Claude proposes under `propose` (an email, a reply, an event, a delete, two changes…), type any line and press Return. The log shows the reads and the change tool answering "Waiting…", but no `WRITE` line until you press Confirm (Cmd + Return). Set `gmail` or `calendar` to `missing` to see "Connect … in Claude to use this.", or to `fails` to see the plain error and no green line. `sort` set to `apps` is a question about your own data: no change tools are offered. The fake email carries a `bcc` that isn't in Balloon's schema, so it is dropped and never sent.

The floating window, the shortcut and the permissions only work in the installed app.

### Maintainer note

The author's copy is the artifact `611dcf71-c3d9-464e-9399-286201fff161`. A new version asks for the permissions again, so batch changes.

## License

MIT. See [LICENSE](LICENSE).
