// The tools Balloon offers Claude. Reads run at once; changes are only recorded,
// and the page sends them itself after Confirm. Pure functions, no DOM.

export const WAITING = "Waiting for the person to confirm. Nothing has happened yet.";
export const MAX_FIELD = 120;

const s = (description) => ({ type: "string", description });
const list = (description) => ({ type: "array", items: { type: "string" }, description });
const int = (description) => ({ type: "integer", description });

// server -> { prefix, reads: {tool: [description, properties, required]}, changes: {...} }
const CATALOG = {
  Gmail: {
    prefix: "Gmail",
    reads: {
      search_threads: ["Search the person's mail with Gmail syntax (from:, subject:, after:YYYY/MM/DD).",
        { query: s("Gmail search query"), pageSize: int("1 to 50") }, []],
      get_thread: ["Read one mail thread by its id, with each message's id and addresses.",
        { threadId: s("Thread id from search_threads") }, ["threadId"]],
    },
    changes: {
      send_message: ["Propose a new email. It is shown to the person, who sends it.",
        { to: list("Plain addresses"), cc: list("Plain addresses"), subject: s("Subject"), body: s("Plain text") }, ["to", "body"]],
      reply: ["Propose a reply to a message. It is shown to the person, who sends it.",
        { messageId: s("Id of the message replied to, from get_thread"), body: s("Plain text"), replyAll: { type: "boolean" } }, ["messageId", "body"]],
    },
  },
  "Google Calendar": {
    prefix: "Calendar",
    reads: {
      list_events: ["List calendar events between two local times (ISO 8601, no offset).",
        { startTime: s("Local ISO time"), endTime: s("Local ISO time"), fullText: s("Words to match") }, []],
      search_events: ["Search the primary calendar's events by words.",
        { query: s("What to look for") }, ["query"]],
    },
    changes: {
      create_event: ["Propose a new event. It is shown to the person, who adds it.",
        { summary: s("Title"), startTime: s("Local ISO time"), endTime: s("Local ISO time"), location: s("Place") }, ["summary", "startTime", "endTime"]],
      update_event: ["Propose moving or renaming an event found by a read. It is shown to the person, who confirms.",
        { eventId: s("Event id from a read"), summary: s("Title"), startTime: s("Local ISO time"), endTime: s("Local ISO time") }, ["eventId"]],
      delete_event: ["Propose deleting an event found by a read. It is shown to the person, who confirms.",
        { eventId: s("Event id from a read"), summary: s("The event's title, for the person to see") }, ["eventId"]],
    },
  },
  dailyOS: {
    prefix: "dailyOS",
    reads: {
      get_today: ["Today in dailyOS: date, habits, deep work, cards with ids.", {}, []],
      recall: ["Search what the person wrote earlier in dailyOS.",
        { query: s("A few of their words"), project: s("Project name"), id: int("Open one entry") }, []],
    },
    changes: {
      log: ["Propose a dailyOS entry, habit ticks or deep work. It is shown to the person, who confirms.",
        { text: s("Their words"), habits_done: list("Exact habit names"), deep_work_minutes: { type: "integer", enum: [50, 80] }, date: s("YYYY-MM-DD") }, []],
      update_task: ["Propose moving or adding a kanban card. It is shown to the person, who confirms.",
        { id: int("Card id"), title: s("Exact card title"), status: { type: "string", enum: ["todo", "in_progress", "done"] } }, []],
      remove: ["Propose deleting one dailyOS thing. It is shown to the person, who confirms.",
        { kind: { type: "string", enum: ["entry", "card", "book", "library_item", "deep_work_session"] }, id: int("Id"), title: s("Exact title, card or book"), date: s("YYYY-MM-DD, a session") }, ["kind"]],
    },
  },
};

// Every tool Balloon may call, per connector: what index.html must declare.
export const TOOLS = Object.fromEntries(Object.entries(CATALOG).map(([k, v]) => [k, [...Object.keys(v.reads), ...Object.keys(v.changes)]]));
export const CHANGE_TOOLS = Object.fromEntries(Object.entries(CATALOG).map(([k, v]) => [k, Object.keys(v.changes)]));
const DELETES = new Set(["Google Calendar/delete_event", "dailyOS/remove"]);

function keep(input, properties) {
  const out = {};
  for (const key of Object.keys(properties)) {
    if (input && input[key] !== undefined && input[key] !== null) out[key] = structuredClone(input[key]);
  }
  return out;
}

function deepFreeze(v) {
  if (v && typeof v === "object") { Object.values(v).forEach(deepFreeze); Object.freeze(v); }
  return v;
}

export const MAX_RECIPIENTS = 20;
export const MAX_BODY = 10 * 1024;

const str = (v) => (typeof v === "string" ? v : "");
const firstStr = (o, keys) => { for (const k of keys) { const v = o[k]; if (typeof v === "string" && v) return v; if (v && typeof v === "object" && typeof v.dateTime === "string") return v.dateTime; if (v && typeof v === "object" && typeof v.date === "string") return v.date; } return ""; };

// Walks a read's answer for events and messages, so a change can only name one it read.
function collect(node, events, messages, depth = 0) {
  if (!node || typeof node !== "object" || depth > 8) return;
  if (Array.isArray(node)) { for (const x of node) collect(x, events, messages, depth + 1); return; }
  const from = firstStr(node, ["from", "sender"]);
  const evId = firstStr(node, ["eventId", "id"]);
  const msgId = firstStr(node, ["messageId", "id"]);
  if (from && msgId) messages.set(msgId, { from, subject: firstStr(node, ["subject"]) });
  else if (evId && (node.summary !== undefined || node.start !== undefined || node.startTime !== undefined)) {
    events.set(evId, { summary: str(node.summary), start: firstStr(node, ["start", "startTime"]) });
  }
  for (const v of Object.values(node)) if (v && typeof v === "object") collect(v, events, messages, depth + 1);
}

function refuse(text) { throw new Error(text); }

// today: dailyOS's today, so a log is checked as the quick path checks it.
// checkLog, toLogArgs: passed in to keep this module free of rules.js.
export function makeRecorder({ today = null, checkLog = null, toLogArgs = null } = {}) {
  let pending = null, tooMany = false;
  const events = new Map(), messages = new Map();
  return {
    saw(server, tool, payload) {
      if (server === "Google Calendar" && (tool === "list_events" || tool === "search_events")) collect(payload, events, new Map());
      if (server === "Gmail" && tool === "get_thread") collect(payload, new Map(), messages);
    },
    record(server, tool, args) {
      if (pending) { tooMany = true; throw new Error("One action per line. Only the first is shown."); }
      const a = structuredClone(args);
      let seen = null;
      const key = `${server}/${tool}`;
      if (key === "Gmail/send_message") {
        const to = Array.isArray(a.to) ? a.to.filter((x) => typeof x === "string" && x.trim()) : [];
        const cc = Array.isArray(a.cc) ? a.cc : [];
        if (!to.length) refuse("Not shown: an email needs at least one address.");
        if (to.length + cc.length > MAX_RECIPIENTS) refuse(`Not shown: at most ${MAX_RECIPIENTS} addresses.`);
      }
      if (key === "Gmail/send_message" || key === "Gmail/reply") {
        if (!str(a.body).trim()) refuse("Not shown: the email has no text.");
        if (new TextEncoder().encode(a.body).length > MAX_BODY) refuse("Not shown: the email is too long.");
      }
      if (key === "Gmail/reply") {
        seen = messages.get(str(a.messageId));
        if (!seen) refuse("Not shown: read the thread with get_thread first, in this turn.");
      }
      if (key === "Google Calendar/update_event" || key === "Google Calendar/delete_event") {
        seen = events.get(str(a.eventId));
        if (!seen) refuse("Not shown: find the event with a read first, in this turn.");
        if (key === "Google Calendar/delete_event") delete a.summary;
      }
      if ((key === "dailyOS/update_task" || key === "dailyOS/remove") && a.id !== undefined) delete a.title;
      if (key === "dailyOS/log" && checkLog && toLogArgs) {
        const log = checkLog({ ...a, type: "log" }, today);
        if (!log) refuse("Not shown: nothing in it matches today's habits.");
        pending = deepFreeze({ server, tool, args: toLogArgs(log) });
        return;
      }
      pending = deepFreeze({ server, tool, args: a, ...(seen ? { seen: structuredClone(seen) } : {}) });
    },
    pending: () => pending,
    tooMany: () => tooMany,
  };
}

// present: connector names that are connected. readOnly: a question, no change tools.
export function buildTools(present, recorder, mcp, { readOnly = false } = {}) {
  const tools = [];
  for (const server of present) {
    const entry = CATALOG[server];
    if (!entry) continue;
    const add = (tool, [description, properties, required], change) => tools.push({
      name: `${entry.prefix}_${tool}`, description, change,
      inputSchema: { type: "object", properties, required },
      execute: change
        ? async (input) => { recorder.record(server, tool, keep(input, properties)); return WAITING; }
        : async (input, context = {}) => {
            const payload = (await mcp.callTool(server, tool, keep(input, properties), { signal: context.signal })).payload;
            if (recorder.saw) recorder.saw(server, tool, payload);
            return payload;
          },
    });
    for (const [tool, spec] of Object.entries(entry.reads)) add(tool, spec, false);
    if (!readOnly) for (const [tool, spec] of Object.entries(entry.changes)) add(tool, spec, true);
  }
  return tools;
}

export function cut(text, max = MAX_FIELD) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

function when(start, end) {
  const [d1, t1 = ""] = String(start || "").split("T");
  const [d2, t2 = ""] = String(end || "").split("T");
  const hm = (t) => t.slice(0, 5);
  if (!start) return "";
  if (!end) return `${d1} ${hm(t1)}`.trim();
  return d1 === d2 ? `${d1} ${hm(t1)} to ${hm(t2)}` : `${d1} ${hm(t1)} to ${d2} ${hm(t2)}`;
}

const COLUMNS = { todo: "To do", in_progress: "In progress", done: "Done" };
const KIND_NAMES = { entry: "entry", card: "card", book: "book", library_item: "library item", deep_work_session: "deep work session" };

export function previewFields(change) {
  const a = change.args || {};
  const seen = change.seen || {};
  const rows = [];
  const put = (label, value) => { if (value !== undefined && value !== null && value !== "") rows.push([label, cut(value)]); };
  const join = (v) => Array.isArray(v) ? v.join(", ") : v;
  switch (`${change.server}/${change.tool}`) {
    case "Gmail/send_message": {
      const n = (Array.isArray(a.to) ? a.to.length : 0) + (Array.isArray(a.cc) ? a.cc.length : 0);
      if (n > 1) put("Recipients", String(n));
    }
      put("To", join(a.to)); put("Cc", join(a.cc)); put("Subject", a.subject); put("Text", a.body); break;
    case "Gmail/reply": put("Reply to", seen.from ? `${seen.from} — ${seen.subject || "(no subject)"}` : ""); put("Text", a.body); if (a.replyAll) put("To", "Everyone on the thread"); break;
    case "Google Calendar/create_event": put("Title", a.summary); put("When", when(a.startTime, a.endTime)); put("Where", a.location); break;
    case "Google Calendar/update_event": put("Event", [seen.summary, when(seen.start)].filter(Boolean).join(", ")); put("Rename to", a.summary); put("When", when(a.startTime, a.endTime)); break;
    case "Google Calendar/delete_event": put("Delete event", [seen.summary, when(seen.start)].filter(Boolean).join(", ")); break;
    case "dailyOS/log": put("Entry", a.text); put("Habits", join(a.habits_done)); put("Minutes", a.deep_work_minutes); put("Day", a.date); break;
    case "dailyOS/update_task": put("Card", a.id !== undefined ? `#${a.id}` : a.title); put("Column", COLUMNS[a.status]); break;
    case "dailyOS/remove": put(`Delete ${KIND_NAMES[a.kind] || "item"}`, a.id !== undefined ? `#${a.id}` : a.title || a.date); break;
    default: break;
  }
  return rows;
}

export function resultLine(change) {
  const a = change.args || {};
  switch (`${change.server}/${change.tool}`) {
    case "Gmail/send_message": {
      const to = Array.isArray(a.to) ? a.to : [];
      if (!to.length) return "Sent";
      return to.length === 1 ? `Sent to ${cut(to[0], 60)}` : `Sent to ${cut(to[0], 60)} and ${to.length - 1} more`;
    }
    case "Gmail/reply": return "Reply sent";
    case "Google Calendar/create_event": return "Event added";
    case "Google Calendar/update_event": return "Event moved";
    case "dailyOS/log": return "Logged";
    case "dailyOS/update_task": return "Card moved";
    default: return isDelete(change) ? "Deleted" : "Done";
  }
}

export function isDelete(change) {
  return !!change && DELETES.has(`${change.server}/${change.tool}`);
}
