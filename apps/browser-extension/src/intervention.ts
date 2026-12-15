import theme from "../static/theme.css";
import styles from "../static/intervention.css";
import { bindAppearance } from "./appearance";
import { icon } from "./icons";
import type { GuardEvaluation } from "./guard";
import { suggestGeneralizedPrompt } from "./local-generalizer";
import { describeReview, renderReasons, renderRevision } from "./review";

type Result = { action: "cancel" | "override" } | { action: "apply"; replacement: string };
type Context = "paste" | "send" | "file" | "pdf";

function panel(signal: AbortSignal, id: string, template: string) {
  const host = document.createElement("div");
  host.id = id;
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>:host{all:initial}${theme}${styles}</style>${template}`;
  bindAppearance(host, signal);
  document.documentElement.append(host);
  signal.addEventListener("abort", () => host.remove(), { once: true });
  return { host, root };
}

export function notice(text: string, action = "Dismiss", onClick?: () => void) {
  const lifetime = new AbortController();
  const { host, root } = panel(lifetime.signal, "confidentiality-guard-notice",
    `<section class="glass notice between" role="status">${icon("info")}<span></span><button class="compact"></button></section>`);
  host.style.top = "12px";
  host.style.bottom = "auto";
  root.querySelector("span")!.textContent = text;
  const button = root.querySelector("button")!;
  button.textContent = action;
  button.onclick = () => { lifetime.abort(); onClick?.(); };
  return () => lifetime.abort();
}

function positionPanel(host: HTMLElement, handle: HTMLElement, anchor: HTMLElement, signal: AbortSignal) {
  const selection = window.getSelection();
  const range = selection?.rangeCount && anchor.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : undefined;
  let drag: { id: number; x: number; y: number } | undefined;
  let manual = false;
  function move(x: number, y: number) {
    host.style.left = `${Math.max(12, Math.min(x, innerWidth - host.offsetWidth - 12))}px`;
    host.style.top = `${Math.max(12, Math.min(y, innerHeight - host.offsetHeight - 12))}px`;
    host.style.right = host.style.bottom = "auto";
  }
  function place() {
    if (manual) return move(host.offsetLeft, host.offsetTop);
    const rect = anchor.getBoundingClientRect();
    const w = host.offsetWidth, h = host.offsetHeight;
    if (!rect.width || !rect.height) return move(innerWidth - w - 12, innerHeight - h - 12);
    const x = rect.right - w;
    if (rect.top >= h + 24) return move(x, rect.top - h - 12);
    if (innerWidth - rect.right >= w + 24) return move(rect.right + 12, rect.top);
    if (rect.left >= w + 24) return move(rect.left - w - 12, rect.top);
    if (innerHeight - rect.bottom >= h + 24) return move(x, rect.bottom + 12);
    const focus = range?.getBoundingClientRect();
    const y = focus?.height ? focus.top : rect.top + rect.height / 2;
    move(x, y > innerHeight / 2 ? 12 : innerHeight - h - 12);
  }
  handle.onpointerdown = event => {
    if (event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX - host.offsetLeft, y: event.clientY - host.offsetTop };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  handle.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    manual = true;
    move(event.clientX - drag.x, event.clientY - drag.y);
  };
  handle.onlostpointercapture = () => { drag = undefined; };
  const observer = new ResizeObserver(place);
  observer.observe(host);
  observer.observe(anchor);
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  window.addEventListener("resize", place, { signal });
  window.addEventListener("scroll", place, { signal, capture: true });
  place();
}

let dismiss: (() => void) | undefined;
export const dismissReview = () => dismiss?.();

export function showReview(evaluation: GuardEvaluation, source: string, anchor: HTMLElement,
  context: Context, restore: () => void): Promise<Result> {
  dismissReview();
  return new Promise(resolve => {
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const { decision, protection, canOverride } = evaluation;
    const file = context === "file" || context === "pdf";
    const { title, reason, count, changes } = describeReview(evaluation);
    const { host, root } = panel(signal, "confidentiality-guard-intervention", `
      <button id="restore" class="glass" aria-label="Show Guard review" hidden>${icon("shield")}</button>
      <section class="card glass" role="alertdialog" aria-labelledby="title" aria-describedby="reason" data-decision="${decision}">
        <header class="row">
          <div class="drag row" title="Drag to move">${icon("shield")} Confidentiality Guard ${icon("grip")}</div>
          <button id="collapse" class="icon-button" aria-label="Collapse review">${icon("minus")}</button>
          <button id="close" class="icon-button" aria-label="Close review">${icon("close")}</button>
        </header>
        <div class="content">
          <div class="row"><span class="tile">${icon(decision)}</span><h2 id="title"></h2></div>
          <p id="reason"></p>
          ${context === "pdf" ? "<p>A revised attachment is a text-only PDF. Layout and images will be lost. For page review, use PDF review in the workspace.</p>" : ""}
          <div class="title" id="label" role="status"></div>
          <div class="preview" tabindex="0" aria-labelledby="label" hidden></div>
          <details><summary>Why this warning?</summary><ul></ul></details>
          <p id="feedback" role="status"></p>
          <div class="actions"></div>
          <div class="footer">
            <button class="quiet compact" id="edit">${file ? "Cancel attachment" : "Edit myself"}</button>
            <button class="quiet compact" id="more" aria-expanded="false" aria-controls="override" hidden>More options</button>
          </div>
          <div id="override" hidden><p></p><button></button></div>
          <div class="privacy">${icon("lock")} Processed on this device</div>
        </div>
      </section>`);
    const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
    get("#title").textContent = title;
    get("#reason").textContent = reason;
    renderReasons(get("ul"), evaluation);
    const finish = (result: Result) => {
      if (signal.aborted) return;
      lifetime.abort();
      dismiss = undefined;
      resolve(result);
    };
    dismiss = () => finish({ action: "cancel" });
    const cancel = () => { finish({ action: "cancel" }); restore(); };
    get("#close").onclick = get("#edit").onclick = cancel;
    const mini = (value: boolean) => {
      host.toggleAttribute("data-mini", value);
      get("section").hidden = value;
      get("#restore").hidden = !value;
      if (value) restore();
      else get("#collapse").focus();
    };
    get("#collapse").onclick = () => mini(true);
    get("#restore").onclick = () => mini(false);
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    }, { signal, capture: true });
    // No edits to the original are allowed to inherit the pending decision.
    anchor.addEventListener("input", () => finish({ action: "cancel" }), { signal });
    const actions = get(".actions");
    const feedback = get("#feedback");
    const preview = get(".preview");
    function button(label: string, primary: boolean, click: () => void) {
      const el = document.createElement("button");
      el.className = primary ? "primary" : "";
      el.textContent = label;
      el.onclick = click;
      actions.append(el);
      return el;
    }
    function offer(text: string, label: string, mode: "single" | "anonymize" | "generalize" = "single") {
      get("#label").textContent = label;
      preview.hidden = false;
      // Avoid constructing thousands of highlights for an entire attachment.
      if (file && text.length > 16000) preview.textContent = text;
      else renderRevision(preview, source, text, mode === "generalize" ? undefined : evaluation);
      const apply = file ? "Attach revised copy" : decision === "block" ? "Remove sensitive details" : "Apply changes";
      button(apply, true, () => finish({ action: "apply", replacement: text }));
      if (mode !== "single") button("Back to options", false, () => {
        choices();
        get(".primary").focus();
      });
    }
    function choices() {
      actions.replaceChildren();
      preview.hidden = true;
      get("#label").textContent = feedback.textContent = "";
      if (decision === "flag" && !file) {
        const generalize = button("Generalize details", true, async () => {
          generalize.disabled = true;
          generalize.textContent = "Generalizing on this device…";
          feedback.textContent = "";
          const result = await suggestGeneralizedPrompt(source);
          if (signal.aborted || !generalize.isConnected) return;
          if (result.status !== "ready" || !result.text || result.text === source) {
            generalize.disabled = false;
            generalize.textContent = "Try generalizing again";
            feedback.textContent = result.text === source ? "The draft did not change. Edit it yourself or try again." : result.message;
            return;
          }
          actions.replaceChildren();
          offer(result.text, "Suggested rewrite · Check facts and deadlines", "generalize");
          preview.focus();
        });
        if (changes) button("Preview anonymized details", false, () => {
          actions.replaceChildren();
          offer(protection.sanitizedText, count, "anonymize");
          preview.focus();
        });
      } else if (changes && protection.sanitizedText !== source) {
        offer(protection.sanitizedText, count);
      }
    }
    choices();
    if (canOverride && context !== "paste") {
      const more = get("#more");
      more.hidden = false;
      more.onclick = () => {
        const section = get("#override");
        section.hidden = !section.hidden;
        more.setAttribute("aria-expanded", String(!section.hidden));
        if (!section.hidden) get("#override button").focus();
      };
      get("#override p").textContent = file
        ? "The original file will be attached with its identifying details."
        : "The original draft will be sent unchanged. Future drafts will still be checked.";
      const proceed = get("#override button");
      proceed.textContent = file ? "Attach original once" : "Send original once";
      proceed.onclick = () => finish({ action: "override" });
    }
    positionPanel(host, get(".drag"), anchor, signal);
    get(".primary, #edit").focus({ preventScroll: true });
  });
}
