import { mountRevision, renderRisk } from "./revision-controls";
import { showProcessing } from "./processing";
import { panel, positionPanel, setReviewOpen } from "./surface";
import { brand, icon } from "./icons";
import type { GuardEvaluation } from "./guard";
import { suggestGeneralizedPrompt } from "./local-generalizer";
import { describeReview, renderReasons, renderRevision } from "./review";

type Result = { action: "cancel" | "override" } | { action: "apply"; replacement: string };
type Context = "paste" | "send" | "file" | "pdf";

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

let dismiss: (() => void) | undefined;
export const dismissReview = () => dismiss?.();

export function showReview(evaluation: GuardEvaluation, source: string, anchor: HTMLElement,
  context: Context, restore: () => void, control?: HTMLElement): Promise<Result> {
  dismissReview();
  return new Promise(resolve => {
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const { decision, protection, canOverride } = evaluation;
    const file = context === "file" || context === "pdf";
    const { title, reason, changes } = describeReview(evaluation);
    const count = `${changes} identifying detail${changes === 1 ? "" : "s"}`;
    const { host, root } = panel(signal, "confidentiality-guard-intervention", `
      <button id="restore" class="glass" aria-label="Show Local Lens review" hidden>
        ${icon("lens")}<span></span>${icon("expand")}
      </button>
      <section class="card glass" role="alertdialog" aria-labelledby="title" aria-describedby="reason" data-decision="${decision}">
        <header>
          <div class="drag" title="Drag to move">
            <span class="brand">${brand}</span>
            <button class="device" aria-label="Privacy and processing" aria-controls="processing" aria-expanded="false" title="Privacy and processing">${icon("lock")}<span>On device</span></button>
            ${icon("grip")}
          </div>
          <button id="details" aria-label="Review details" title="Review details" aria-expanded="false" aria-controls="findings">${icon("info")}</button>
          <button id="collapse" aria-label="Collapse review" title="Minimize">${icon("minus")}</button>
          <button id="close" aria-label="Close review" title="Close (Esc)">${icon("close")}</button>
        </header>
        <div class="content">
          <h2 id="title" aria-live="polite"></h2>
          <div id="processing" class="processing-body" hidden></div>
          <p id="reason"></p>
          <div class="risk-list" hidden></div>
          ${context === "pdf" ? "<p>The revised attachment will be a text-only PDF. Use PDF review in the workspace to keep the page layout.</p>" : ""}
          <div class="preview" tabindex="0" aria-label="Suggested revision" hidden></div>
          <div class="revision-tools" hidden></div>
          <div id="findings" hidden><ul></ul></div>
          <p id="feedback" role="status"></p>
          <div id="override" hidden><p></p><button></button></div>
        </div>
        <footer>
          <button id="more" aria-label="More options" title="More options" aria-expanded="false" aria-controls="override" hidden>${icon("more")}</button>
          <button id="edit">${file ? "Cancel attachment" : "Edit myself"}</button>
          <div class="actions"></div>
        </footer>
      </section>`);
    const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
    const heading = get("#title");
    const explanation = get("#reason");
    const preview = get(".preview");
    const actions = get(".actions");
    const feedback = get("#feedback");
    const more = get("#more");
    const details = get("#details");
    const device = get(".device");
    const processing = get("#processing");
    const risk = get(".risk-list");
    let controls: ReturnType<typeof mountRevision> | undefined;
    function toggleProcessing(value: boolean) {
      processing.hidden = !value;
      device.setAttribute("aria-expanded", String(value));
      if (value) {
        closeOptions();
        showProcessing(processing);
        get(".content").scrollTop = 0;
      }
    }
    device.onclick = () => toggleProcessing(processing.hidden);
    const primary = () => actions.querySelector<HTMLButtonElement>(".primary");
    const closeOptions = () => {
      get("#override").hidden = true;
      more.setAttribute("aria-expanded", "false");
    };
    get("#restore span").textContent = decision === "sanitize" ? count : decision === "block" ? "Sending blocked" : "Review draft";
    renderReasons(get("ul"), evaluation);
    details.onclick = () => {
      toggleProcessing(false);
      closeOptions();
      const findings = get("#findings");
      findings.hidden = !findings.hidden;
      details.setAttribute("aria-expanded", String(!findings.hidden));
      if (!findings.hidden) findings.scrollIntoView({ block: "nearest" });
    };
    const finish = (result: Result) => {
      if (signal.aborted) return;
      controls?.dispose();
      lifetime.abort();
      setReviewOpen(false);
      dismiss = undefined;
      resolve(result);
    };
    dismiss = () => finish({ action: "cancel" });
    const cancel = () => { finish({ action: "cancel" }); restore(); };
    get("#close").onclick = get("#edit").onclick = cancel;
    const mini = (value: boolean) => {
      closeOptions();
      toggleProcessing(false);
      controls?.escape();
      host.toggleAttribute("data-mini", value);
      get("section").hidden = value;
      get("#restore").hidden = !value;
      if (value) restore();
      else get("#collapse").focus({ preventScroll: true });
    };
    get("#collapse").onclick = () => mini(true);
    get("#restore").onclick = () => mini(false);

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!processing.hidden) { toggleProcessing(false); device.focus(); }
        else if (controls?.escape()) return;
        else if (!get("#override").hidden) { closeOptions(); more.focus(); }
        else if (!get("#findings").hidden) { details.click(); details.focus(); }
        else cancel();
        return;
      }
      // Keep the shortcut inside our review. Never invoke a send or an override.
      if (event.target !== host || host.hasAttribute("data-mini") || event.isComposing || controls?.editing) return;
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat && get("#override").hidden && processing.hidden) primary()?.click();
      }
    }, { signal, capture: true });
    anchor.addEventListener("input", () => finish({ action: "cancel" }), { signal });

    function button(label: string, primaryAction: boolean, click: () => void, shortLabel = label) {
      const el = document.createElement("button");
      el.textContent = shortLabel;
      el.setAttribute("aria-label", label);
      el.title = label;
      if (primaryAction) {
        el.className = "primary";
        el.setAttribute("aria-keyshortcuts", "Meta+Enter Control+Enter");
        const key = document.createElement("kbd");
        key.setAttribute("aria-hidden", "true");
        key.textContent = /Mac/.test(navigator.platform) ? "⌘ ↵" : "Ctrl ↵";
        el.append(key);
      }
      el.onclick = () => { closeOptions(); click(); };
      actions.append(el);
      return el;
    }

    function resetView() {
      controls?.dispose();
      controls = undefined;
      risk.hidden = true;
      toggleProcessing(false);
      closeOptions();
      get("#findings").hidden = true;
      details.setAttribute("aria-expanded", "false");
      get(".content").scrollTop = preview.scrollTop = 0;
      actions.removeAttribute("aria-busy");
      actions.replaceChildren();
      feedback.textContent = "";
    }

    function offer(text: string, mode: "single" | "anonymize" | "generalize") {
      resetView();
      if (mode !== "single") {
        heading.textContent = mode === "generalize" ? "Review the rewrite" : "Review replacements";
        explanation.hidden = false;
        explanation.textContent = mode === "generalize"
          ? "Check key facts and deadlines before applying."
          : "The remaining facts may still identify this matter.";
        button("Back to options", false, () => {
          choices();
          primary()?.focus();
        }, "Back");
      }
      preview.hidden = false;
      const apply = file ? "Attach revised copy" : decision === "block" ? "Remove details" : "Apply changes";
      let replacement = text;
      const accept = button(apply, true, () => finish({ action: "apply", replacement }));
      if (file) {
        if (text.length > 16000) preview.textContent = text;
        else renderRevision(preview, source, text, evaluation);
      } else {
        controls = mountRevision(preview, get(".revision-tools"), source, text,
          mode === "generalize" ? undefined : evaluation, (value, locked) => {
            replacement = value;
            accept.disabled = locked;
          });
      }
      if (mode !== "single" && !host.hasAttribute("data-mini")) preview.focus({ preventScroll: true });
    }

    function choices() {
      resetView();
      preview.hidden = true;
      heading.textContent = decision === "sanitize" ? count + " found" : title;
      explanation.textContent = reason;
      explanation.hidden = decision === "sanitize";
      if (decision === "flag" && !file) {
        renderRisk(risk, evaluation, source);
        if (changes) button("Anonymize details", false, () => offer(protection.sanitizedText, "anonymize"), "Anonymize");
        const generalize = button("Generalize details", true, async () => {
          generalize.disabled = true;
          generalize.textContent = "Generalizing…";
          actions.setAttribute("aria-busy", "true");
          feedback.textContent = "";
          const result = await suggestGeneralizedPrompt(source);
          if (signal.aborted || !generalize.isConnected) return;
          actions.removeAttribute("aria-busy");
          if (result.status !== "ready" || !result.text || result.text === source) {
            generalize.disabled = false;
            generalize.textContent = "Try again";
            feedback.textContent = result.text === source ? "The draft didn’t change. Edit it yourself or try again." : result.message;
            return;
          }
          offer(result.text, "generalize");
        }, "Generalize");
      } else if (changes && protection.sanitizedText !== source) {
        offer(protection.sanitizedText, "single");
      }
    }
    choices();
    if (canOverride && context !== "paste") {
      more.hidden = false;
      more.onclick = () => {
        const section = get("#override");
        section.hidden = !section.hidden;
        more.setAttribute("aria-expanded", String(!section.hidden));
        if (!section.hidden) {
          toggleProcessing(false);
          get("#findings").hidden = true;
          details.setAttribute("aria-expanded", "false");
          section.scrollIntoView({ block: "nearest" });
        }
      };
      get("#override p").textContent = file
        ? "This attaches the original file with its identifying details."
        : "This sends the unchanged draft immediately. Future drafts will still be checked.";
      const proceed = get("#override button");
      proceed.textContent = file ? "Attach original once" : "Send original once";
      proceed.onclick = () => finish({ action: "override" });
    }
    setReviewOpen(true);
    positionPanel(host, get(".drag"), anchor, signal, dismissReview, control);
    (primary()?.disabled ? preview : primary() ?? get("#edit")).focus({ preventScroll: true });
  });
}
