import type { GuardEvaluation } from "./guard";
import { icon } from "./icons";
import { checkPreserved } from "./preserved";
import { revisionParts, riskBreakdown } from "./review";

export function renderRisk(container: HTMLElement, evaluation: GuardEvaluation, source: string) {
  const rows = riskBreakdown(evaluation, source);
  container.hidden = !rows.length;
  container.replaceChildren(...rows.map(({ label, detail }) => {
    const row = document.createElement("details");
    const name = document.createElement("summary");
    const why = document.createElement("span");
    name.textContent = label;
    why.textContent = detail;
    row.append(name, why);
    return row;
  }));
}

function verifyFacts(container: HTMLElement, source: string, revision: string, onChange: () => void) {
  const facts = checkPreserved(source, revision);
  const changed = facts.filter(item => !item.kept);
  const kept = facts.filter(item => item.kept);
  container.replaceChildren();
  container.hidden = !facts.length;

  function group(items: typeof facts, missing: boolean) {
    if (!items.length) return;
    const section = document.createElement("div");
    section.className = missing ? "fact-warning" : "fact-kept";
    const title = document.createElement("strong");
    title.innerHTML = missing ? icon("flag") + "Changed or missing" : icon("check") + "In both drafts";
    section.append(title);
    const values = document.createElement("span");
    values.textContent = items.map(item => item.text).join(" · ");
    section.append(values);
    container.append(section);
  }
  group(kept, false);
  group(changed, true);
  if (!changed.length) return;
  const confirm = document.createElement("label");
  const check = document.createElement("input");
  check.type = "checkbox";
  check.onchange = onChange;
  confirm.append(check, "I reviewed the changed or missing details");
  container.append(confirm);
  return check;
}

// Compare and edit only the proposed revision. The caller owns applying it.
export function mountRevision(
  preview: HTMLElement, tools: HTMLElement, original: string, revision: string,
  evaluation: GuardEvaluation | undefined, update: (text: string, locked: boolean) => void,
) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const parts = revisionParts(original, revision, evaluation);
  let value = revision;
  let editing: number | undefined;
  let comparing = false;
  let confirmed: HTMLInputElement | undefined;
  const notify = () => update(value, comparing || editing !== undefined || !!(confirmed && !confirmed.checked)
    || !value.trim() || value === original);
  tools.hidden = false;
  tools.innerHTML = `<div class="edit-box" hidden>
    <textarea rows="2" aria-label="Replacement text" spellcheck="false" autocomplete="off"></textarea>
    <div class="row"><button type="button" class="cancel-part">Cancel</button>
      <button type="button" class="save-part">Save edit</button></div>
    </div>
    <div class="facts" aria-live="polite"></div>
    <div class="compare-row">
      <button type="button" class="compare" aria-pressed="false" aria-label="Hold to compare original" title="Hold with the pointer, Space or Enter">
        ${icon("compare")}<span>Hold to compare</span>
      </button>
      <span class="edit-hint">Select a highlight to edit</span>
    </div>`;
  const get = <T extends HTMLElement = HTMLElement>(sel: string) => tools.querySelector<T>(sel)!;
  const compare = get<HTMLButtonElement>(".compare");
  const box = get(".edit-box");
  const editor = get<HTMLTextAreaElement>("textarea");
  const save = get<HTMLButtonElement>(".save-part");
  const hint = get(".edit-hint");
  const revised = document.createElement("span");
  const before = document.createElement("span");
  before.hidden = true;
  preview.replaceChildren(revised, before);
  const buttons = new Map<number, HTMLButtonElement>();
  parts.forEach((part, index) => {
    if (!part.changed) return revised.append(part.text);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "replacement";
    button.title = "Edit this replacement";
    const mark = document.createElement("mark");
    mark.textContent = part.text;
    button.append(mark);
    buttons.set(index, button);
    button.onclick = () => {
      if (comparing || editing !== undefined) return;
      editing = index;
      box.hidden = false;
      editor.value = part.text;
      save.disabled = true;
      compare.disabled = true;
      notify();
      editor.focus({ preventScroll: true });
      editor.select();
      box.scrollIntoView({ block: "nearest" });
    };
    revised.append(button);
  });
  hint.hidden = !buttons.size;

  function verify() {
    confirmed = verifyFacts(get(".facts"), original, value, notify);
    notify();
  }
  function finishEdit(commit: boolean) {
    if (editing === undefined) return;
    const button = buttons.get(editing)!;
    if (commit) {
      parts[editing]!.text = editor.value;
      button.querySelector("mark")!.textContent = editor.value;
      value = parts.map(part => part.text).join("");
    }
    editing = undefined;
    box.hidden = true;
    compare.disabled = false;
    if (commit) verify();
    else notify();
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest" });
  }
  save.onclick = () => finishEdit(true);
  editor.oninput = () => { save.disabled = !editor.value.trim() || editor.value === parts[editing!]!.text; };
  editor.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") finishEdit(false);
      else if (!save.disabled) finishEdit(true);
    }
  };
  get(".cancel-part").onclick = () => finishEdit(false);

  let scroll = 0;
  function compareWithOriginal(active: boolean) {
    if (active === comparing || editing !== undefined) return;
    comparing = active;
    if (active) {
      scroll = preview.scrollTop;
      // Keep the target under the pointer even when the two texts wrap differently.
      preview.style.height = preview.getBoundingClientRect().height + "px";
    }
    revised.hidden = active;
    before.hidden = !active;
    before.textContent = active ? original : "";
    hint.hidden = active || !buttons.size;
    compare.setAttribute("aria-pressed", String(active));
    get(".compare span").textContent = active ? "Showing original" : "Hold to compare";
    if (!active) preview.style.removeProperty("height");
    preview.scrollTop = scroll;
    notify();
  }
  const release = () => compareWithOriginal(false);
  compare.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return;
    compare.setPointerCapture(event.pointerId);
    compareWithOriginal(true);
  };
  compare.onpointerup = compare.onlostpointercapture = compare.onpointercancel = release;
  compare.oncontextmenu = event => event.preventDefault();
  compare.onkeydown = event => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) compareWithOriginal(true);
  };
  compare.onkeyup = event => { if (event.key === " " || event.key === "Enter") release(); };
  compare.onblur = release;
  window.addEventListener("blur", release, { signal });
  document.addEventListener("visibilitychange", release, { signal });
  verify();
  return {
    get editing() { return editing !== undefined; },
    escape() {
      if (comparing) release();
      else if (editing !== undefined) finishEdit(false);
      else return false;
      return true;
    },
    dispose() {
      lifetime.abort();
      preview.style.removeProperty("height");
      tools.replaceChildren();
      tools.hidden = true;
    },
  };
}
