export const MAX_TEXT = 2000;
export const DAYS_BACK = 30;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function validDay(s) {
  const m = typeof s === "string" && DATE.exec(s);
  if (!m) return false;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return isoDay(ms) === s;
}

function pastDate(raw, todayDate) {
  if (!validDay(raw) || !validDay(todayDate)) return null;
  const [y, m, d] = todayDate.split("-").map(Number);
  const oldest = isoDay(Date.UTC(y, m - 1, d - DAYS_BACK));
  return raw < todayDate && raw >= oldest ? raw : null;
}

export function checkLog(raw, today) {
  if (!raw || typeof raw !== "object" || raw.type !== "log") return null;
  const text = (typeof raw.text === "string" ? raw.text : String(raw.text ?? "")).trim().slice(0, MAX_TEXT);
  const board = (today && today.habits) || [];
  const habits = [];
  for (const asked of Array.isArray(raw.habits_done) ? raw.habits_done : []) {
    const found = board.find((h) => typeof asked === "string" && h.name.toLowerCase() === asked.trim().toLowerCase());
    if (found && !habits.includes(found.name)) habits.push(found.name);
  }
  const n = Number(raw.deep_work_minutes);
  // dailyOS refuses deep_work_minutes without text
  const minutes = text && (n === 50 || n === 80) ? n : null;
  if (!text && habits.length === 0) return null;
  return { text, habits, minutes, date: pastDate(raw.date, today && today.date) };
}

export function toLogArgs(log) {
  const args = {};
  if (log.text) args.text = log.text;
  if (log.habits.length) args.habits_done = log.habits;
  if (log.minutes) args.deep_work_minutes = log.minutes;
  if (log.date) args.date = log.date;
  return args;
}

export function previewLines(log) {
  const lines = [];
  if (log.text) lines.push(["Log", log.text]);
  if (log.habits.length) lines.push(["Tick", log.habits.join(", ")]);
  if (log.minutes) lines.push(["Deep work", `${log.minutes} min`]);
  if (log.date) {
    const [y, m, d] = log.date.split("-").map(Number);
    const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB",
      { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).replace(/,/g, "");
    lines.push(["Day", day]);
  }
  return lines;
}

export function savedLine(answer, log) {
  const parts = [];
  let ok = true;
  if (log.text) {
    if (answer.logged) parts.push("Logged");
    else { parts.push("Entry wasn't saved"); ok = false; }
  }
  if (log.habits.length) {
    if (Array.isArray(answer.habits_ticked)) {
      const ticked = answer.habits_ticked;
      const lower = ticked.map((n) => n.toLowerCase());
      if (ticked.length) parts.push(`ticked ${ticked.join(", ")}`);
      for (const name of log.habits) {
        if (!lower.includes(name.toLowerCase())) { parts.push(`${name} wasn't ticked`); ok = false; }
      }
    } else {
      const n = Number(answer.habits_ticked_count) || 0;
      parts.push(`ticked ${n} habit${n === 1 ? "" : "s"}`);
      if (n !== log.habits.length) ok = false;
    }
  }
  if (log.minutes) {
    if (Number(answer.deep_work_minutes) > 0) parts.push(`${log.minutes} min deep work`);
    else { parts.push("deep work wasn't saved"); ok = false; }
  }
  const line = parts.join(" · ");
  return { line: line.charAt(0).toUpperCase() + line.slice(1), ok };
}

export function errorLine(code) {
  switch (code) {
    case "rate_limited": return "Claude limit reached. Try again later.";
    case "not_granted":
    case "sampling_disabled":
    case "not_declared":
    case "capability_disabled": return "Balloon isn't allowed to use Claude.";
    case "refused": return "Claude declined that one.";
    case "session_expired": return "Sign in to Claude again.";
    case "offline": return "You're offline.";
    case "dailyos": return "dailyOS isn't connected. Asking still works.";
    case "dailyos_log": return "Couldn't reach dailyOS, so nothing was logged. Try again.";
    case "send_failed": return "Couldn't send. Nothing was sent.";
    case "calendar_failed": return "Couldn't reach Calendar. Check it before trying again.";
    case "save_failed": return "Couldn't save to dailyOS. Check it before trying again.";
    case "one_action": return "One action per line. Nothing was done.";
    default: return "Couldn't reach Claude. Try again.";
  }
}

export function httpsLink(url) {
  if (typeof url !== "string") return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function keyFromEvent(e) {
  return { key: e.key, metaKey: !!(e.metaKey || e.ctrlKey), repeat: !!e.repeat };
}

export function keyAction(key, phase) {
  if (key.key === "Escape") return phase === "saving" ? null : "close";
  if (key.key !== "Enter") return null;
  if (key.metaKey) return phase === "preview" && !key.repeat ? "confirm" : null;
  return phase === "idle" || phase === "answer" || phase === "error" ? "send" : null;
}

export const SAVED_FADE_MS = 2000;

// A press runs fn once; every later press (even in the same tick) is a no-op.
export function oneShot(fn) {
  let used = false;
  return (...args) => { if (used) return Promise.resolve(undefined); used = true; return fn(...args); };
}

export function confirmText(change, keys) {
  const del = change && ((change.server === "Google Calendar" && change.tool === "delete_event")
    || (change.server === "dailyOS" && change.tool === "remove"));
  return `${del ? "Delete" : "Confirm"} ${keys}`;
}

const KNOWN = ["Gmail", "Google Calendar", "dailyOS"];
export function presentServers(listed) {
  const servers = (listed && Array.isArray(listed.servers)) ? listed.servers : [];
  return KNOWN.filter((n) => servers.some((s) => s && s.server === n && s.authStatus !== "needs_reauth"));
}

// Each opening of the bar is a new chat. Only a change that is being sent
// survives, so its result still shows and it is never sent twice.
export function startsFresh(phase) { return phase !== "saving"; }

// The apps row: every app Balloon can use, and whether it is connected now.
const CHIP_LABELS = { "Gmail": "Gmail", "Google Calendar": "Calendar", "dailyOS": "dailyOS" };
export function connectorChips(present) {
  const on = new Set(present || []);
  return KNOWN.map((name) => ({ label: CHIP_LABELS[name] || name, on: on.has(name) }));
}

// Typing "/" alone shows the apps row instead of asking anything.
export function isAppsCommand(text) { return String(text).trim() === "/"; }
