import { previewLines, httpsLink } from "./rules.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function hostOf(url) {
  try { return new URL(url).host.replace(/^www\./, ""); } catch { return url; }
}

function button(label, className, onClick, disabled) {
  const b = el("button", className, label);
  b.type = "button";
  b.disabled = Boolean(disabled);
  b.addEventListener("click", onClick);
  return b;
}

export function render(root, state, handlers) {
  root.replaceChildren();
  const { phase, answer } = state;

  if (phase === "thinking" && !(answer && answer.text)) {
    root.append(el("div", "status", "Thinking…"));
  }

  if (answer && answer.text && (phase === "thinking" || phase === "answer" || phase === "error")) {
    const scroll = el("div", "answer-scroll");
    scroll.append(el("div", "answer", answer.text));
    root.append(scroll);
  }

  if (phase === "answer" && answer) {
    const links = (answer.sources || []).filter((s) => httpsLink(s.url));
    if (links.length) {
      const list = el("ul", "sources");
      for (const s of links) {
        const li = document.createElement("li");
        const a = el("a", "", s.title || hostOf(s.url));
        a.href = httpsLink(s.url);
        a.target = "_blank";
        a.rel = "noopener";
        li.append(a);
        list.append(li);
      }
      root.append(list);
    }
    const actions = el("div", "actions");
    actions.append(button("Copy", "", (e) => handlers.onCopy(e.currentTarget)));
    root.append(actions);
  }

  if (state.note) root.append(el("div", "note", state.note));
  if (phase === "error" && state.line) root.append(el("div", "error", state.line));

  if (phase === "preview" || phase === "saving") {
    const dl = el("dl", "preview");
    for (const [label, value] of previewLines(state.pending)) {
      dl.append(el("dt", "", label), el("dd", "", value));
    }
    root.append(dl);
    const saving = phase === "saving";
    const actions = el("div", "actions");
    actions.append(
      button("Cancel", "", handlers.onCancel, saving),
      button(saving ? "Saving…" : `Confirm ${handlers.confirmLabel || "⌘↩"}`, "primary", handlers.onConfirm, saving),
    );
    root.append(actions);
  }

  if (phase === "saved") {
    root.append(el("div", `saved-line ${state.ok ? "ok" : "warn"}`, state.ok ? `${state.line} ✓` : state.line));
  }
}

export function contentHeight(root) {
  const bar = root.closest(".bar") || root;
  return Math.ceil(bar.getBoundingClientRect().height);
}
