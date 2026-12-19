export const ASK_RULES =
  "You answer in a small one-line bar on the desktop. Answer briefly: one sentence or a few short lines, plain text, no Markdown, no headings. Search the web only when the question needs current facts.";

export const MAX_TURNS = 10;

export function readPrompt(message, today) {
  const habits = (today.habits || []).map((h) => h.name).join("\n");
  return [
    "Decide whether the message below reports something the user did (a log) or is a question (ask).",
    'Reply with only JSON: {"type": "ask"} or {"type": "log", "text": "...", "habits_done": ["..."], "deep_work_minutes": 50, "date": "YYYY-MM-DD"}.',
    "Leave out the fields that don't apply.",
    "text: a brief note in the user's own words, never invented. Always give text when there is a deep work session.",
    "habits_done: only habits from the list below that the message clearly completes.",
    "deep_work_minutes: only for a deep work session, 50 or 80, whichever is closer.",
    "date: only for an earlier day the user named, at most 30 days back.",
    "",
    `Today: ${today.date}, ${today.weekday}`,
    "Habits:",
    habits,
    "",
    "Message:",
    message,
  ].join("\n");
}

export function askTurns(history, message) {
  return [
    { role: "user", content: ASK_RULES },
    ...history.slice(-MAX_TURNS),
    { role: "user", content: message },
  ];
}
