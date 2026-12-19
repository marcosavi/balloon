// A stand-in for window.claude, steered by the panel in dev.html. Not published.
export const OPTIONS = {
  read: ["ask", "log", "invalid_json", "rate_limited"],
  answer: ["short", "long", "sources", "slow", "refused"],
  today: ["today", "fails"],
  log: ["all ticked", "Exercise not ticked", "fails"],
  sample: ["available", "missing"],
  mcp: ["available", "missing"],
};

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject({ code: "aborted", message: "aborted" }); });
});

export function makeFake(settings, note) {
  const sample = async (input, options = {}) => {
    note("sample", { turns: input.length, webSearch: Boolean(options.webSearch), cache: options.cache });
    const { signal, onText } = options;
    const mode = settings.answer;
    if (mode === "refused") throw { code: "refused", message: "refused" };
    if (mode === "slow") {
      const words = "This is a slow answer that streams in over about three seconds so Esc can be tried midway.".split(" ");
      let text = "";
      for (let i = 0; i < words.length; i++) {
        await wait(3000 / words.length, signal);
        text += (i ? " " : "") + words[i];
        onText?.(text);
      }
      return { text, sources: [] };
    }
    await wait(500, signal);
    const text = mode === "long"
      ? Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of a long answer.`).join("\n")
      : "It is about 21 degrees and sunny in Lisbon right now.";
    onText?.(text);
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
    switch (settings.read) {
      case "log": return { type: "log", text: "ran 5 km, 80 minutes on the deck", habits_done: ["Exercise"], deep_work_minutes: 80 };
      case "invalid_json": throw { code: "invalid_json", message: "bad json" };
      case "rate_limited": throw { code: "rate_limited", message: "limit" };
      default: return { type: "ask" };
    }
  };
  sample.limits = async () => ({ webSearch: true });

  const mcp = {
    async callTool(server, tool, input) {
      note(`mcp ${tool}`, input);
      await wait(400);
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

  return {
    async use(name) {
      if (name === "sample") return settings.sample === "missing" ? null : sample;
      if (name === "mcp") return settings.mcp === "missing" ? null : mcp;
      return null;
    },
  };
}
