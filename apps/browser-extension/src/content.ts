import type { Policy } from "@confidentiality-guard/policy-engine";
import { parseLocalDocument } from "./document-scrubber";
import { evaluateGuard, type GuardEvaluation } from "./guard";
import { suggestGeneralizedPrompt } from "./local-generalizer";
import type { AuditEvent, Message, Response } from "./messages";

type ScanSource = AuditEvent["source"];
type Editable = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
type DialogAction = "cancel" | "generalize" | "override" | "personal" | "sanitize";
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
let personalModeForTab = false;
const approvedPrompts = new Set<string>();

const promptKey = (text: string): string => text.trim().replace(/\s+/g, " ");
const approvePrompt = (text: string): void => {
  if (text.trim()) approvedPrompts.add(promptKey(text));
};
const consumePromptApproval = (text: string): boolean => approvedPrompts.delete(promptKey(text));
const requiresIntervention = (evaluation: GuardEvaluation): boolean =>
  evaluation.decision === "block" || (!personalModeForTab && evaluation.decision !== "allow");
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
  sanitize: { title: "Ready to replace" },
  flag: { title: "Matter may be identifiable" },
  block: { title: "Secret detected" },
  allow: { title: "No intervention" },
} as const;

let dismissDialog: (() => void) | undefined;

const makeDialogDraggable = (host: HTMLElement, header: HTMLElement, signal: AbortSignal): void => {
  let drag: { pointerId: number; offsetX: number; offsetY: number } | undefined;
  const position = (left: number, top: number): void => {
    const margin = 12;
    host.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - host.offsetWidth - margin))}px`;
    host.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - host.offsetHeight - margin))}px`;
    host.style.right = "auto";
    host.style.bottom = "auto";
  };

  header.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag) return;
    const rect = host.getBoundingClientRect();
    header.setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    event.preventDefault();
  });
  header.addEventListener("pointermove", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    position(event.clientX - drag.offsetX, event.clientY - drag.offsetY);
  });
  header.addEventListener("lostpointercapture", (event) => {
    if (drag?.pointerId === event.pointerId) drag = undefined;
  });
  const observer = new ResizeObserver(() => {
    if (!host.style.left) return;
    const rect = host.getBoundingClientRect();
    position(rect.left, rect.top);
  });
  observer.observe(host);
  window.addEventListener("resize", () => {
    const rect = host.getBoundingClientRect();
    position(rect.left, rect.top);
  }, { signal });
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
};

const showDialog = (
  evaluation: GuardEvaluation,
  sourceText: string,
  anchor?: Element | null,
  options: { allowGeneralize?: boolean } = {},
): Promise<DialogResult> => new Promise((resolve) => {
  dismissDialog?.();
  const restoreEditorFocus = anchor instanceof HTMLElement
    && (anchor instanceof HTMLInputElement || anchor instanceof HTMLTextAreaElement || anchor.isContentEditable)
    ? createFocusRestorer(anchor)
    : undefined;
  const copy = dialogCopy[evaluation.decision];
  const tone = evaluation.decision;
  const host = document.createElement("div");
  host.id = "confidentiality-guard-intervention";
  host.style.cssText = "position:fixed;z-index:2147483647;right:12px;bottom:12px;width:min(440px,calc(100vw - 24px));font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;pointer-events:none";
  if (anchor) {
    const rect = anchor.getBoundingClientRect();
    const right = Math.max(12, window.innerWidth - rect.right);
    host.style.right = `${Math.min(right, Math.max(12, window.innerWidth - 452))}px`;
  }
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { color-scheme: light; }
      * { box-sizing: border-box; }
      .card { --tone:#386f9c; --soft:#eef5fa; display:flex; flex-direction:column; max-height:calc(100dvh - 24px); pointer-events:auto; overflow:hidden; color:#182126; background:#fff; border:1px solid #dfe4df; border-radius:18px; box-shadow:0 20px 60px rgba(21,37,31,.22); animation:cg-in .16s ease-out; }
      .card.flag { --tone:#a86720; --soft:#fbf3e9; }
      .card.block { --tone:#a3423d; --soft:#f9eceb; }
      .drag-header { flex:none; padding:16px 16px 0; cursor:grab; user-select:none; touch-action:none; }
      .drag-header:active { cursor:grabbing; }
      .content { padding:0 16px 16px; overflow:auto; }
      h2 { margin:0; font-size:17px; line-height:1.25; letter-spacing:-.012em; }
      .preview { max-height:112px; overflow:auto; margin:12px 0 0; padding:10px 11px; white-space:pre-wrap; word-break:break-word; color:#35433d; background:var(--soft); border:1px solid color-mix(in srgb,var(--tone) 30%,white); border-radius:10px; font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
      .feedback { margin:10px 0 0; color:#a3423d; font-size:11px; line-height:1.4; }
      .actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px; margin-top:12px; }
      button { min-width:0; width:100%; border:0; border-radius:9px; padding:9px 10px; font:720 11px/1.25 inherit; cursor:pointer; }
      .primary { color:#fff; background:#173f38; }
      .block .primary { background:#a3423d; }
      .alternative { color:#173f38; background:#fff; border:1px solid #9bb2a9; }
      .alternative:hover { background:#f2f7f4; }
      .secondary { grid-column:1/-1; padding:5px; color:#647078; background:transparent; font-weight:650; }
      .privacy { margin:7px 0 0; color:#8a938e; font-size:9px; text-align:center; }
      @keyframes cg-in { from { opacity:0; transform:translateY(8px) scale(.985); } }
      @media (prefers-reduced-motion:reduce) { .card { animation:none; } }
    </style>
    <section class="card ${tone}" role="alertdialog" aria-labelledby="cg-title">
      <div class="drag-header" title="Drag to move"><h2 id="cg-title"></h2></div>
      <div class="content">
        <pre class="preview" hidden></pre>
        <p class="feedback" role="status" hidden></p>
        <div class="actions"></div>
        <p class="privacy">On-device · prompt text is not logged</p>
      </div>
    </section>`;
  const title = shadow.querySelector<HTMLElement>("h2");
  const header = shadow.querySelector<HTMLElement>(".drag-header");
  const feedback = shadow.querySelector<HTMLElement>(".feedback");
  const preview = shadow.querySelector<HTMLElement>(".preview");
  const actions = shadow.querySelector<HTMLElement>(".actions");
  if (!title || !header || !feedback || !preview || !actions) throw new Error("Unable to render intervention");
  title.textContent = copy.title;
  const replacement = evaluation.protection.sanitizedText;
  const hasReplacement = evaluation.protection.scrub.report.transformations.length > 0;
  if (hasReplacement) {
    preview.hidden = false;
    preview.textContent = replacement;
  }
  const lifetime = new AbortController();
  const finish = (result: DialogResult, restoreFocus = true): void => {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    dismissDialog = undefined;
    host.remove();
    if (result.action === "cancel" && restoreFocus) restoreEditorFocus?.();
    resolve(result);
  };
  dismissDialog = () => finish({ action: "cancel" }, false);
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
    const generalize = makeButton("Generalize", "primary", "generalize");
    generalize.onclick = () => {
      generalize.disabled = true;
      generalize.textContent = "Generalizing…";
      void suggestGeneralizedPrompt(sourceText).then((suggestion) => {
        if (lifetime.signal.aborted) return;
        if (suggestion.status === "ready" && suggestion.text) {
          finish({ action: "generalize", replacement: suggestion.text });
          return;
        }
        generalize.disabled = false;
        generalize.textContent = "Generalize";
        feedback.hidden = false;
        feedback.textContent = suggestion.message;
      });
    };
    actions.append(generalize);
    if (evaluation.protection.scrub.report.transformations.length > 0) {
      actions.append(makeButton("Anonymize", "alternative", "sanitize"));
    }
  }
  if (evaluation.decision === "block" && evaluation.protection.scrub.report.transformations.length > 0) actions.append(makeButton("Remove it", "primary", "sanitize"));
  if (evaluation.policy.destination.service === "chatgpt" && evaluation.decision !== "block") {
    actions.append(makeButton("Personal tab", "alternative", "personal"));
  }
  if (evaluation.canOverride) actions.append(makeButton("Continue once", "alternative", "override"));
  actions.append(makeButton(evaluation.decision === "block" ? "Close" : evaluation.decision === "flag" ? "Edit myself" : "Review", "secondary", "cancel"));
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") finish({ action: "cancel" });
  };
  document.addEventListener("keydown", onKeyDown, { capture: true, signal: lifetime.signal });
  document.documentElement.append(host);
  makeDialogDraggable(host, header, lifetime.signal);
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
      if (!requiresIntervention(evaluation)) return;
      const result = await showDialog(evaluation, pastedPrompt, editable);
      if (result.action === "personal") personalModeForTab = true;
      if (result.action === "sanitize") {
        replaceEditable(editable, evaluation.protection.sanitizedText);
        approvePrompt(evaluation.protection.sanitizedText);
      }
      if (result.action === "generalize" && result.replacement) {
        replaceEditable(editable, result.replacement);
        approvePrompt(result.replacement);
      }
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
  if (consumePromptApproval(readEditable(editable))) return;
  event.preventDefault();
  void evaluate(readEditable(editable), "submit").then(async (evaluation) => {
    if (!requiresIntervention(evaluation)) return resumeSend(editable);
    const sourceText = readEditable(editable);
    const result = await showDialog(evaluation, sourceText, editable);
    if (result.action === "sanitize") {
      replaceEditable(editable, evaluation.protection.sanitizedText);
      if (evaluation.decision !== "block") resumeSend(editable);
    }
    if (result.action === "generalize" && result.replacement) {
      replaceEditable(editable, result.replacement);
      resumeSend(editable);
    }
    if (result.action === "personal") {
      personalModeForTab = true;
      resumeSend(editable);
    }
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
  if (consumePromptApproval(readEditable(editable))) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return resumeSend(editable, button);
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  void evaluate(readEditable(editable), "submit").then(async (evaluation) => {
    if (!requiresIntervention(evaluation)) return resumeSend(editable, button);
    const sourceText = readEditable(editable);
    const result = await showDialog(evaluation, sourceText, editable);
    if (result.action === "sanitize") {
      replaceEditable(editable, evaluation.protection.sanitizedText);
      if (evaluation.decision !== "block") resumeSend(editable, button);
    }
    if (result.action === "generalize" && result.replacement) {
      replaceEditable(editable, result.replacement);
      resumeSend(editable, button);
    }
    if (result.action === "personal") {
      personalModeForTab = true;
      resumeSend(editable, button);
    }
    if (result.action === "override") resumeSend(editable, button);
  });
}, true);

document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || !loadedPolicy) return;
  const editable = findEditable(event.target);
  if (!editable || !readEditable(editable).trim()) return;
  if (consumePromptApproval(readEditable(editable))) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void evaluate(readEditable(editable), "keyboard").then(async (evaluation) => {
    if (!requiresIntervention(evaluation)) return resumeSend(editable);
    const sourceText = readEditable(editable);
    const result = await showDialog(evaluation, sourceText, editable);
    if (result.action === "sanitize") {
      replaceEditable(editable, evaluation.protection.sanitizedText);
      if (evaluation.decision !== "block") resumeSend(editable);
    }
    if (result.action === "generalize" && result.replacement) {
      replaceEditable(editable, result.replacement);
      resumeSend(editable);
    }
    if (result.action === "personal") {
      personalModeForTab = true;
      resumeSend(editable);
    }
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
        if (!requiresIntervention(evaluation)) {
          approvedFiles.push(file);
          continue;
        }
        const result = await showDialog(evaluation, document.text, input, { allowGeneralize: false });
        if (result.action === "personal") {
          personalModeForTab = true;
          approvedFiles.push(file);
          continue;
        }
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
