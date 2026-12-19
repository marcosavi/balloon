// A stand-in for window.claude, steered by the panel in dev.html. Not published.
export const OPTIONS = {
  read: ["ask", "log", "invalid_json", "rate_limited"],
  // The second quick read, for lines that aren't a plain dailyOS log.
  sort: ["action", "apps", "web", "invalid_json"],
  // What fake Claude proposes on an "action" line (one change tool call, or two).
  propose: ["email", "reply", "event", "move event", "delete event", "delete unread event", "card", "dailyOS remove", "two changes", "nothing"],
  gmail: ["connected", "missing", "fails"],
  calendar: ["connected", "missing", "fails"],
  answer: ["short", "long", "sources", "slow", "refused"],
  today: ["today", "fails"],
  log: ["all ticked", "Exercise not ticked", "fails"],
  sample: ["available", "missing"],
  mcp: ["available", "missing"],
  // none: no desktop (bar in the page). browser: install-only. installed-offer: install-only, app present.
  // setup-prompt: both permissions at "prompt" (Set up grants them, then reloads). setup-denied: they end "denied".
  // setup-claude-refused: permissions granted by Set up, sample refuses. bar: granted, window calls are logged.
  desktop: ["none", "browser", "installed-offer", "setup-prompt", "setup-denied", "setup-claude-refused", "bar", "bar-shortcut-taken", "bar-hide-fails"],
};

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject({ code: "aborted", message: "aborted" }); });
});

export function makeFake(settings, note) {
  const sample = async (input, options = {}) => {
    if (settings.desktop === "setup-claude-refused" && typeof input === "string") throw { code: "not_granted", message: "no" };
    if (options.tools) return withTools(options);
    note("sample", { turns: typeof input === "string" ? 1 : input.length, webSearch: Boolean(options.webSearch), cache: options.cache });
    const { signal, onText } = options;
    const mode = settings.answer;
    if (mode === "refused") throw { code: "refused", message: "refused" };
    if (mode === "slow") {
      const words = "This is a slow answer that streams in over about three seconds so Esc can be tried midway.".split(" ");
      let text = "";
      for (let i = 0; i < words.length; i++) {
        await wait(3000 / words.length, signal);
        text += (i ? " " : "") + words[i];
        onText?.({ text, delta: words[i] });
      }
      return { text, sources: [] };
    }
    await wait(500, signal);
    const text = mode === "long"
      ? Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of a long answer.`).join("\n")
      : "It is about 21 degrees and sunny in Lisbon right now.";
    onText?.({ text, delta: text });
    const sources = mode === "sources" ? [
      { url: "https://www.example.com/weather", title: "Example Weather" },
      { url: "https://news.example.org/lisbon", title: "" },
      { url: "http://insecure.example.com/x", title: "Not shown (http)" },
    ] : [];
    return { text, sources };
  };
  sample.json = async (input, options = {}) => {
    note("sample.json", { modelTier: options.modelTier, cache: options.cache });
    await wait(300, options.signal);
    if (String(input).startsWith("Sort the message")) {
      if (settings.sort === "invalid_json") throw { code: "invalid_json", message: "bad json" };
      return { type: settings.sort };
    }
    switch (settings.read) {
      case "log": return { type: "log", text: "ran 5 km, 80 minutes on the deck", habits_done: ["Exercise"], deep_work_minutes: 80 };
      case "invalid_json": throw { code: "invalid_json", message: "bad json" };
      case "rate_limited": throw { code: "rate_limited", message: "limit" };
      default: return { type: "ask" };
    }
  };
  // Plays Claude with tools: one read, then the proposal picked in the panel.
  // A change tool only records; the log shows no connector write until Confirm.
  const withTools = async ({ tools, signal }) => {
    note("sample (tools)", { tools: tools.map((t) => t.name) });
    const run = async (name, input) => {
      const tool = tools.find((t) => t.name === name);
      if (!tool) { note("fake Claude: no tool", name); return null; }
      try { const out = await tool.execute(input, { signal }); note(`tool ${name} ->`, out); return out; }
      catch (e) { note(`tool ${name} threw`, e.message || e.code); return null; }
    };
    await wait(400, signal);
    const read = tools.find((t) => t.name === "Calendar_list_events") ? "Calendar_list_events"
      : tools.find((t) => t.name === "Gmail_search_threads") ? "Gmail_search_threads" : "dailyOS_get_today";
    await run(read, {});
    const later = (h) => { const d = new Date(Date.now() + 864e5); return `${d.toISOString().slice(0, 10)}T${h}:00`; };
    const P = {
      email: ["Gmail_send_message", { to: ["ana@example.com"], subject: "Tomorrow", body: "Hi Ana, see you at 10. ".repeat(12).trim(), bcc: ["hidden@example.com"] }],
      reply: ["Gmail_reply", { messageId: "m-42", body: "Thanks, that works." }],
      event: ["Calendar_create_event", { summary: "Coffee with Ana", startTime: later("10:00"), endTime: later("10:30"), location: "Café" }],
      "move event": ["Calendar_update_event", { eventId: "ev-7", summary: "Standup", startTime: later("11:00"), endTime: later("11:15") }],
      "delete event": ["Calendar_delete_event", { eventId: "ev-7", summary: "Standup" }],
      card: ["dailyOS_update_task", { title: "Landing page", status: "done" }],
      "dailyOS remove": ["dailyOS_remove", { kind: "card", title: "Old idea" }],
    };
    if (settings.propose === "reply" && tools.find((t) => t.name === "Gmail_get_thread")) await run("Gmail_get_thread", { threadId: "t-1" });
    P["delete unread event"] = ["Calendar_delete_event", { eventId: "ev-99", summary: "Dentist" }];
    if (settings.propose === "two changes") { await run(...P.email); await run(...P.event); }
    else if (P[settings.propose]) await run(...P[settings.propose]);
    const text = settings.propose === "nothing" ? "You have two events tomorrow and one unread email." : "Here it is for you to check.";
    return { text, sources: [] };
  };
  sample.limits = async () => ({ webSearch: true });

  const WRITES = new Set(["send_message", "reply", "create_event", "update_event", "delete_event", "log", "update_task", "remove"]);
  const SWITCH = { Gmail: "gmail", "Google Calendar": "calendar" };
  const mcp = {
    async listTools() {
      const servers = ["dailyOS", "Gmail", "Google Calendar"]
        .filter((n) => !SWITCH[n] || settings[SWITCH[n]] !== "missing")
        .map((server) => ({ server, authStatus: "connected", tools: [] }));
      note("mcp listTools", servers.map((s) => s.server));
      return { servers };
    },
    async callTool(server, tool, input) {
      note(WRITES.has(tool) ? `WRITE ${server} ${tool}` : `read ${server} ${tool}`, input);
      await wait(400);
      const sw = settings[SWITCH[server]];
      if (sw === "missing") throw { code: "server_not_connected", message: server };
      if (sw === "fails") throw { code: "tool_error", message: "secret body text must not show" };
      if (server === "Gmail") {
        if (tool === "search_threads") return { content: [], payload: { threads: [{ id: "t-1", messages: [{ id: "m-42", sender: "ana@example.com", subject: "Tomorrow" }] }] } };
        if (tool === "get_thread") return { content: [], payload: { id: input.threadId, messages: [{ id: "m-42", sender: "ana@example.com", subject: "Tomorrow at 10" }] } };
        return { content: [], payload: { id: "sent-1", threadId: "t-1" } };
      }
      if (server === "Google Calendar") {
        if (tool === "list_events" || tool === "search_events") return { content: [], payload: { events: [{ id: "ev-7", summary: "Standup", start: { dateTime: "2026-12-20T09:00:00" } }] } };
        return { content: [], payload: { id: input.eventId || "ev-new" } };
      }
      if (tool === "update_task" || tool === "remove" || tool === "recall") return { content: [], payload: { ok: true } };
      if (tool === "get_today") {
        if (settings.today === "fails") throw { code: "mcp_error", message: "down" };
        const habits = ["Exercise", "Reading", "Deep work"].map((name) => ({ name, done_today: false }));
        const payload = { date: new Date().toISOString().slice(0, 10), weekday: new Date().toLocaleDateString("en-US", { weekday: "long" }), habits };
        return { content: [], payload };
      }
      if (tool === "log") {
        if (settings.log === "fails") throw { code: "mcp_error", message: "down" };
        const ticked = settings.log === "all ticked" ? input.habits_done || [] : [];
        return { content: [], payload: { logged: true, habits_ticked: ticked, deep_work_minutes: input.deep_work_minutes || 0 } };
      }
      throw { code: "unknown_tool", message: tool };
    },
  };

  const desktopFake = makeDesktop(settings, note);
  return {
    controls: desktopFake.controls,
    async use(name) {
      if (name === "desktop") return desktopFake.api;
      if (name === "sample") return settings.sample === "missing" ? null : sample;
      if (name === "mcp") return settings.mcp === "missing" ? null : mcp;
      return null;
    },
  };
}

// A fake `desktop` that logs every call. Permission and window state live in
// sessionStorage so a reload behaves like the real window rebuilding.
function makeDesktop(settings, note) {
  const mode = settings.desktop;
  const KEY = "fakeDesktop:" + mode;
  const saved = JSON.parse(sessionStorage.getItem(KEY) || "null") || {
    perms: mode.startsWith("bar") ? { overlay: "granted", shortcuts: "granted" } : { overlay: "prompt", shortcuts: "prompt" },
    applied: {},
  };
  const store = () => sessionStorage.setItem(KEY, JSON.stringify(saved));
  let shortcut = null;
  const app = () => document.getElementById("app");
  const log = (what, detail) => note("desktop." + what, detail ?? "");

  if (mode === "none") return { api: null, controls: {} };
  const install = {
    state: async () => (mode === "installed-offer" ? "installed" : "available"),
    request: async () => { log("install.request"); return "installed"; },
    open: mode === "installed-offer" ? async () => { log("install.open"); return "opened"; } : undefined,
  };
  if (mode === "browser" || mode === "installed-offer") return { api: { install }, controls: {} };

  const api = {
    install,
    permissions: {
      state: async (name) => { log("permissions.state", saved.perms); return name ? saved.perms[name] : { ...saved.perms, notifications: "unavailable", "menu-bar": "unavailable", "full-access": "unavailable" }; },
      request: async (names) => {
        log("permissions.request", names);
        for (const n of names) if (saved.perms[n] === "prompt") saved.perms[n] = mode === "setup-denied" ? "denied" : "granted";
        store();
        return { ...saved.perms };
      },
      manage: async () => { log("permissions.manage"); },
    },
    window: {
      getOptions: async () => { log("window.getOptions"); return { options: saved.applied, applied: saved.applied }; },
      setOptions: async (opts) => {
        log("window.setOptions", opts);
        saved.applied = opts; store();
        setTimeout(() => { log("(reload)"); location.reload(); }, 200);
        return { applied: "now", reloading: true, options: opts };
      },
      show: async () => { log("window.show"); app().style.visibility = "visible"; },
      hide: async () => {
        log("window.hide");
        if (mode === "bar-hide-fails") throw new Error("ENOSYS: hide is off");
        app().style.visibility = "hidden";
      },
      setBounds: async (b) => { log("window.setBounds", b); },
      setVisibleOnAllWorkspaces: async (v, o) => { log("window.setVisibleOnAllWorkspaces", [v, o]); },
    },
    screen: {
      getAllDisplays: async () => [
        { bounds: { x: 1440, y: 0, width: 1920, height: 1080 }, workArea: { x: 1440, y: 25, width: 1920, height: 1055 } },
        { bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 25, width: 1440, height: 875 } },
      ],
    },
    globalShortcut: {
      register: async (accel, cb) => {
        log("globalShortcut.register", accel);
        if (mode === "bar-shortcut-taken") return false;
        shortcut = cb;
        return true;
      },
    },
    app: { dock: { setIcon: async (url) => { log("app.dock.setIcon", { bytes: url.length, png: url.startsWith("data:image/png") }); return { written: true }; } } },
  };
  return {
    api,
    controls: {
      shortcut: () => shortcut?.(),
      blur: () => window.dispatchEvent(new Event("blur")),
      reset: () => { sessionStorage.removeItem(KEY); },
    },
  };
}
