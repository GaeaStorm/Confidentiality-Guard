import type { Policy } from "@confidentiality-guard/policy-engine";
import { parseLocalDocument } from "./document-scrubber";
import { evaluateGuard, guardReasons, type GuardEvaluation } from "./guard";
import { suggestGeneralizedPrompt } from "./local-generalizer";
import type { AuditEvent, Message, Response } from "./messages";

type ScanSource = AuditEvent["source"];
type Editable = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
type DialogAction = "cancel" | "generalize" | "override" | "sanitize";
type DialogResult = { action: DialogAction; replacement?: string };

const serviceFromHost = (host: string): string => {
  if (host === "chatgpt.com" || host.endsWith(".chatgpt.com")) return "chatgpt";
  if (host.endsWith(".clio.com")) return "clio";
  if (host.endsWith(".harvey.ai")) return "harvey";
  return "unknown";
};

const destination = (): { service: string; host: string; path: string } => ({
  host: location.hostname,
  path: location.pathname,
  service: serviceFromHost(location.hostname),
});

const send = async (message: Message): Promise<Response> => chrome.runtime.sendMessage(message) as Promise<Response>;

let policyPromise: Promise<Policy> | undefined;
let loadedPolicy: Policy | undefined;
const loadPolicy = (): Promise<Policy> => {
  policyPromise ??= send({ type: "GET_POLICY" }).then((response) => {
    if (!response.ok || !("policy" in response)) throw new Error("Unable to load policy");
    loadedPolicy = response.policy;
    return loadedPolicy;
  });
  return policyPromise;
};

void loadPolicy().catch(() => undefined);
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local" || area === "managed") {
    policyPromise = undefined;
    loadedPolicy = undefined;
    void loadPolicy().catch(() => undefined);
  }
});

const readEditable = (target: EventTarget | null): string => {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return target.value;
  if (target instanceof HTMLElement && target.isContentEditable) return target.innerText;
  return "";
};

const findEditable = (target: EventTarget | null): Editable | null => {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return target;
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>("[contenteditable='true']");
};

const createFocusRestorer = (editable: Editable): (() => void) => {
  if (editable instanceof HTMLInputElement && editable.type === "file") {
    return () => editable.focus({ preventScroll: true });
  }
  if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
    const start = editable.selectionStart ?? editable.value.length;
    const end = editable.selectionEnd ?? start;
    return () => {
      editable.focus({ preventScroll: true });
      editable.setSelectionRange(Math.min(start, editable.value.length), Math.min(end, editable.value.length));
    };
  }

  const selection = window.getSelection();
  const savedRange = selection?.rangeCount && editable.contains(selection.getRangeAt(0).commonAncestorContainer)
    ? selection.getRangeAt(0).cloneRange()
    : undefined;
  return () => {
    editable.focus({ preventScroll: true });
    const currentSelection = window.getSelection();
    if (!currentSelection) return;
    const range = savedRange && savedRange.startContainer.isConnected
      ? savedRange
      : document.createRange();
    if (!savedRange || !savedRange.startContainer.isConnected) {
      range.selectNodeContents(editable);
      range.collapse(false);
    }
    currentSelection.removeAllRanges();
    currentSelection.addRange(range);
  };
};

const replaceEditable = (editable: Editable, text: string): void => {
  if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
    editable.value = text;
    editable.focus({ preventScroll: true });
    editable.setSelectionRange(text.length, text.length);
  } else {
    editable.focus({ preventScroll: true });
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editable);
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (!document.execCommand("insertText", false, text)) editable.textContent = text;
  }
  editable.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }));
};

const createAuditEvent = (evaluation: GuardEvaluation, source: ScanSource): AuditEvent => ({
  id: crypto.randomUUID(),
  timestamp: new Date().toISOString(),
  service: evaluation.policy.destination.service,
  host: evaluation.policy.destination.host,
  decision: evaluation.decision === "block" ? "block" : evaluation.decision === "allow" ? "allow" : "warn",
  guardDecision: evaluation.decision,
  protectionAction: evaluation.protection.action,
  narrativeSignalKinds: evaluation.protection.narrative.signals.map((signal) => signal.kind),
  transformationKinds: evaluation.protection.scrub.report.transformations.map((item) => item.kind),
  findingKinds: evaluation.policy.findings.map((finding) => finding.kind),
  matchedRuleIds: evaluation.policy.matchedRuleIds,
  source,
});

const evaluate = async (text: string, source: ScanSource): Promise<GuardEvaluation> => {
  const policy = loadedPolicy ?? await loadPolicy();
  const evaluation = await evaluateGuard(policy, destination(), text);
  if (evaluation.decision !== "allow") void send({ type: "AUDIT_EVENT", event: createAuditEvent(evaluation, source) });
  return evaluation;
};

const dialogCopy = {
  sanitize: { status: "Details found", title: "Ready to replace", body: "Names and numbers can be scrubbed locally." },
  flag: { status: "High re-ID risk", title: "Matter may be identifiable", body: "The combination of facts is unusually specific." },
  block: { status: "Blocked", title: "Secret detected", body: "Remove the secret before continuing." },
  allow: { status: "Safe", title: "No intervention", body: "No configured risk signal was found." },
} as const;

const humanize = (value: string): string => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

const showDialog = (
  evaluation: GuardEvaluation,
  sourceText: string,
  anchor?: Element | null,
  options: { allowGeneralize?: boolean } = {},
): Promise<DialogResult> => new Promise((resolve) => {
  document.querySelector("#confidentiality-guard-intervention")?.remove();
  const restoreEditorFocus = anchor instanceof HTMLElement
    && (anchor instanceof HTMLInputElement || anchor instanceof HTMLTextAreaElement || anchor.isContentEditable)
    ? createFocusRestorer(anchor)
    : undefined;
  const copy = dialogCopy[evaluation.decision];
  const tone = evaluation.decision;
  const host = document.createElement("div");
  host.id = "confidentiality-guard-intervention";
  host.style.cssText = "position:fixed;z-index:2147483647;right:16px;bottom:16px;width:min(520px,calc(100vw - 24px));font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;pointer-events:none";
  if (anchor) {
    const rect = anchor.getBoundingClientRect();
    const right = Math.max(12, window.innerWidth - rect.right);
    host.style.right = `${Math.min(right, Math.max(12, window.innerWidth - 320))}px`;
  }
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { color-scheme: light; }
      * { box-sizing: border-box; }
      .card { --tone:#386f9c; --soft:#eef5fa; pointer-events:auto; overflow:hidden; color:#182126; background:#fff; border:1px solid #dfe4df; border-radius:18px; box-shadow:0 20px 60px rgba(21,37,31,.22); animation:cg-in .16s ease-out; }
      .card.flag { --tone:#a86720; --soft:#fbf3e9; }
      .card.block { --tone:#a3423d; --soft:#f9eceb; }
      .window { display:flex; align-items:center; gap:7px; padding:11px 16px; color:#647078; border-bottom:1px solid #edf0ed; font-size:10px; }
      .window i { display:block; width:6px; height:6px; border-radius:50%; background:#cbd2cd; box-shadow:10px 0 #cbd2cd,20px 0 #cbd2cd; margin-right:20px; }
      .content { padding:18px; }
      .status { display:inline-flex; align-items:center; gap:7px; padding:6px 9px; color:var(--tone); background:var(--soft); border-radius:999px; font-size:11px; font-weight:750; }
      .status::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--tone); }
      h2 { margin:13px 0 5px; font-size:20px; line-height:1.25; letter-spacing:-.015em; }
      .summary { margin:0; color:#647078; font-size:13px; line-height:1.45; }
      .signals { display:flex; flex-wrap:wrap; gap:6px; margin:13px 0 0; }
      .signals:empty { display:none; }
      .signal { padding:5px 8px; color:var(--tone); background:var(--soft); border-radius:999px; font-size:10px; font-weight:700; }
      .preview { max-height:132px; overflow:auto; margin:14px 0 0; padding:12px 13px; white-space:pre-wrap; word-break:break-word; color:#35433d; background:var(--soft); border:1px solid color-mix(in srgb,var(--tone) 35%,white); border-radius:11px; font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
      .reasons { margin:13px 0 0; padding:0; list-style:none; color:#647078; font-size:11px; line-height:1.5; }
      .reasons li + li { margin-top:4px; }
      .reasons li::before { content:"·"; margin-right:7px; color:var(--tone); font-weight:900; }
      .actions { display:grid; gap:7px; margin-top:16px; }
      button { width:100%; border:0; border-radius:11px; padding:11px 14px; font:750 12px/1.2 inherit; cursor:pointer; }
      .primary { color:#fff; background:#173f38; }
      .block .primary { background:#a3423d; }
      .alternative { color:#173f38; background:#fff; border:1px solid #9bb2a9; }
      .alternative:hover { background:#f2f7f4; }
      .secondary { padding:7px; color:#647078; background:transparent; font-weight:650; }
      .privacy { margin:10px 0 0; color:#8a938e; font-size:9px; text-align:center; }
      @keyframes cg-in { from { opacity:0; transform:translateY(8px) scale(.985); } }
      @media (prefers-reduced-motion:reduce) { .card { animation:none; } }
    </style>
    <section class="card ${tone}" role="alertdialog" aria-labelledby="cg-title" aria-describedby="cg-summary">
      <div class="window"><i></i><span class="destination"></span></div>
      <div class="content">
        <span class="status"></span>
        <h2 id="cg-title"></h2>
        <p id="cg-summary" class="summary"></p>
        <div class="signals"></div>
        <pre class="preview" hidden></pre>
        <ul class="reasons"></ul>
        <div class="actions"></div>
        <p class="privacy">On-device · prompt text is not logged</p>
      </div>
    </section>`;
  const destinationLabel = shadow.querySelector<HTMLElement>(".destination");
  const status = shadow.querySelector<HTMLElement>(".status");
  const title = shadow.querySelector<HTMLElement>("h2");
  const summary = shadow.querySelector<HTMLElement>(".summary");
  const signals = shadow.querySelector<HTMLElement>(".signals");
  const preview = shadow.querySelector<HTMLElement>(".preview");
  const reasons = shadow.querySelector<HTMLUListElement>(".reasons");
  const actions = shadow.querySelector<HTMLElement>(".actions");
  if (!destinationLabel || !status || !title || !summary || !signals || !preview || !reasons || !actions) throw new Error("Unable to render intervention");
  destinationLabel.textContent = humanize(evaluation.policy.destination.service);
  status.textContent = copy.status;
  title.textContent = copy.title;
  summary.textContent = copy.body;
  const signalKinds = evaluation.decision === "flag"
    ? evaluation.protection.narrative.signals.map((signal) => signal.kind)
    : evaluation.protection.scrub.report.transformations.map((item) => item.kind);
  signals.replaceChildren(...Array.from(new Set(signalKinds)).slice(0, 4).map((kind) => {
    const chip = document.createElement("span");
    chip.className = "signal";
    chip.textContent = humanize(kind);
    return chip;
  }));
  const replacement = evaluation.protection.sanitizedText;
  const hasReplacement = evaluation.protection.scrub.report.transformations.length > 0;
  if (hasReplacement) {
    preview.hidden = false;
    preview.textContent = replacement;
  }
  reasons.replaceChildren(...guardReasons(evaluation).slice(0, 3).map((reason) => {
    const item = document.createElement("li");
    item.textContent = reason;
    return item;
  }));
  const finish = (result: DialogResult): void => {
    document.removeEventListener("keydown", onKeyDown, true);
    host.remove();
    if (result.action === "cancel") restoreEditorFocus?.();
    resolve(result);
  };
  const makeButton = (label: string, className: string, action: DialogAction): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.onclick = () => finish({ action });
    return button;
  };
  if (evaluation.decision === "sanitize") actions.append(makeButton("Replace & continue", "primary", "sanitize"));
  if (evaluation.decision === "flag" && options.allowGeneralize !== false) {
    const generalize = makeButton("Generalize prompt", "primary", "generalize");
    generalize.onclick = () => {
      generalize.disabled = true;
      generalize.textContent = "Generalizing on-device…";
      void suggestGeneralizedPrompt(sourceText).then((suggestion) => {
        if (suggestion.status === "ready" && suggestion.text) {
          finish({ action: "generalize", replacement: suggestion.text });
          return;
        }
        generalize.disabled = false;
        generalize.textContent = "Generalize prompt";
        summary.textContent = suggestion.message;
      });
    };
    actions.append(generalize);
    if (evaluation.protection.scrub.report.transformations.length > 0) {
      actions.append(makeButton("Anonymize", "alternative", "sanitize"));
    }
  }
  if (evaluation.decision === "block" && evaluation.protection.scrub.report.transformations.length > 0) actions.append(makeButton("Remove it", "primary", "sanitize"));
  if (evaluation.canOverride) actions.append(makeButton("Continue once", "primary", "override"));
  actions.append(makeButton(evaluation.decision === "block" ? "Close" : evaluation.decision === "flag" ? "Edit myself" : "Review", "secondary", "cancel"));
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") finish({ action: "cancel" });
  };
  document.addEventListener("keydown", onKeyDown, true);
  document.documentElement.append(host);
  shadow.querySelector<HTMLButtonElement>(".primary, .secondary")?.focus();
});

const bypassForms = new WeakSet<HTMLFormElement>();
const bypassButtons = new WeakSet<HTMLElement>();
const bypassFileInputs = new WeakSet<HTMLInputElement>();

const resumeSend = (editable: Editable, button?: HTMLElement | null): void => {
  const form = editable.closest("form");
  if (form) {
    bypassForms.add(form);
    form.requestSubmit();
    return;
  }
  const candidate = button ?? editable.parentElement?.querySelector<HTMLElement>("button[aria-label*='Send' i],button[title*='Send' i],button[type='submit']");
  if (candidate) {
    bypassButtons.add(candidate);
    candidate.click();
  }
};

document.addEventListener("paste", (event) => {
  const editable = findEditable(event.target);
  if (!editable || !event.clipboardData?.getData("text/plain")) return;

  // Let the host editor handle its native paste first. This preserves rich
  // editor state in ChatGPT/Clio/Harvey and leaves the text available when the
  // user chooses "Edit myself". Scan the resulting full prompt on the next task.
  window.setTimeout(() => {
    const pastedPrompt = readEditable(editable);
    if (!pastedPrompt.trim()) return;
    void evaluate(pastedPrompt, "paste").then(async (evaluation) => {
      if (evaluation.decision === "allow") return;
      const result = await showDialog(evaluation, pastedPrompt, editable);
      if (result.action === "sanitize") replaceEditable(editable, evaluation.protection.sanitizedText);
      if (result.action === "generalize" && result.replacement) replaceEditable(editable, result.replacement);
    }).catch(() => undefined);
  }, 0);
}, true);

document.addEventListener("submit", (event) => {
  if (!(event.target instanceof HTMLFormElement)) return;
  const form = event.target;
  if (bypassForms.delete(form)) return;
  const editables = Array.from(form.querySelectorAll<Editable>("textarea,input[type='text'],[contenteditable='true']"));
  const editable = editables.find((candidate) => readEditable(candidate).trim().length > 0);
  if (!editable) return;
  event.preventDefault();
  void evaluate(readEditable(editable), "submit").then(async (evaluation) => {
    if (evaluation.decision === "allow") return resumeSend(editable);
    const sourceText = readEditable(editable);
    const result = await showDialog(evaluation, sourceText, editable);
    if (result.action === "sanitize") {
      replaceEditable(editable, evaluation.protection.sanitizedText);
      if (evaluation.decision === "sanitize") resumeSend(editable);
    }
    if (result.action === "generalize" && result.replacement) replaceEditable(editable, result.replacement);
    if (result.action === "override") resumeSend(editable);
  });
}, true);

document.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>("button,[role='button']") : null;
  if (!button || bypassButtons.delete(button) || !loadedPolicy) return;
  const label = `${button.getAttribute("aria-label") ?? ""} ${button.getAttribute("title") ?? ""} ${button.textContent ?? ""}`;
  if (!/\b(send|submit|ask)\b/i.test(label)) return;
  const scope: ParentNode = button.closest("form") ?? button.parentElement ?? document;
  const editable = Array.from(scope.querySelectorAll<Editable>("textarea,input[type='text'],[contenteditable='true']")).reverse().find((candidate) => readEditable(candidate).trim().length > 0);
  if (!editable) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void evaluate(readEditable(editable), "submit").then(async (evaluation) => {
    if (evaluation.decision === "allow") return resumeSend(editable, button);
    const sourceText = readEditable(editable);
    const result = await showDialog(evaluation, sourceText, editable);
    if (result.action === "sanitize") {
      replaceEditable(editable, evaluation.protection.sanitizedText);
      if (evaluation.decision === "sanitize") resumeSend(editable, button);
    }
    if (result.action === "generalize" && result.replacement) replaceEditable(editable, result.replacement);
    if (result.action === "override") resumeSend(editable, button);
  });
}, true);

document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || !loadedPolicy) return;
  const editable = findEditable(event.target);
  if (!editable || !readEditable(editable).trim()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void evaluate(readEditable(editable), "keyboard").then(async (evaluation) => {
    if (evaluation.decision === "allow") return resumeSend(editable);
    const sourceText = readEditable(editable);
    const result = await showDialog(evaluation, sourceText, editable);
    if (result.action === "sanitize") {
      replaceEditable(editable, evaluation.protection.sanitizedText);
      if (evaluation.decision === "sanitize") resumeSend(editable);
    }
    if (result.action === "generalize" && result.replacement) replaceEditable(editable, result.replacement);
    if (result.action === "override") resumeSend(editable);
  });
}, true);

document.addEventListener("change", (event) => {
  if (!(event.target instanceof HTMLInputElement) || event.target.type !== "file") return;
  const input = event.target;
  if (bypassFileInputs.delete(input)) return;
  const files = Array.from(input.files ?? []);
  if (files.length === 0) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void (async () => {
    const approvedFiles: File[] = [];
    try {
      for (const file of files) {
        const document = await parseLocalDocument(file);
        const evaluation = await evaluate(document.text, "file");
        if (evaluation.decision === "allow") {
          approvedFiles.push(file);
          continue;
        }
        const result = await showDialog(evaluation, document.text, input, { allowGeneralize: false });
        if (result.action === "override" && evaluation.canOverride) {
          approvedFiles.push(file);
          continue;
        }
        if (result.action === "sanitize") {
          approvedFiles.push(await document.createSanitized(evaluation.protection.sanitizedText));
          continue;
        }
        input.value = "";
        return;
      }
      const transfer = new DataTransfer();
      approvedFiles.forEach((file) => transfer.items.add(file));
      input.files = transfer.files;
      bypassFileInputs.add(input);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (error) {
      input.value = "";
      input.setCustomValidity(error instanceof Error ? error.message : "The attachment could not be processed locally.");
      input.reportValidity();
      window.setTimeout(() => input.setCustomValidity(""), 5_000);
    }
  })();
}, true);
