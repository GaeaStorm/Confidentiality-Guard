import type { Policy } from "@confidentiality-guard/policy-engine";
import { parseLocalDocument } from "./document-scrubber";
import { evaluateGuard, type GuardEvaluation } from "./guard";
import { dismissReview, notice, showReview } from "./intervention";
import type { AuditEvent, Message, Response, TabMessage, TabStatus } from "./messages";
import { serviceFromHost } from "./review";

type ScanSource = AuditEvent["source"];
type Editable = HTMLElement;
const destination = () => ({ host: location.hostname, path: location.pathname, service: serviceFromHost(location.hostname) });
const send = (message: Message): Promise<Response> => chrome.runtime.sendMessage(message);

let policyPromise: Promise<Policy> | undefined;
let generation = 0;
const loadPolicy = () => policyPromise ??= send({ type: "GET_POLICY" }).then(response => {
  if (!response.ok || !("policy" in response)) throw new Error("Unable to load policy");
  return response.policy;
}).catch(error => { policyPromise = undefined; throw error; });

let personal = false;
let removeReminder: (() => void) | undefined;
function setPersonal(enabled: boolean) {
  if (enabled === personal) return;
  generation++;
  dismissReview();
  personal = enabled;
  removeReminder?.();
  removeReminder = enabled
    ? notice("Personal mode · Warnings paused. Blocks still apply.", "Resume", () => setPersonal(false))
    : undefined;
}

chrome.runtime.onMessage.addListener((message: TabMessage, sender, respond: (status: TabStatus) => void) => {
  if (sender.url !== chrome.runtime.getURL("popup.html")) return;
  if (message.type !== "GET_TAB_STATUS" && message.type !== "SET_PERSONAL_MODE") return;
  const pending = loadPolicy();
  void pending.then(policy => {
    if (policyPromise !== pending) return respond({ active: false });
    const service = destination().service;
    const canPause = service === "chatgpt" && policy.flagHandling === "can_ignore";
    if (message.type === "SET_PERSONAL_MODE") setPersonal(canPause && message.enabled);
    respond({ active: true, service, personal, canPause });
  }).catch(() => respond({ active: false }));
  return true;
});

const requiresIntervention = (evaluation: GuardEvaluation) =>
  evaluation.decision !== "allow" && !(personal && evaluation.canOverride);

void loadPolicy().catch(() => undefined);
chrome.storage.onChanged.addListener((changes, area) => {
  if ((area !== "local" && area !== "managed") || !changes.policy) return;
  generation++;
  dismissReview();
  setPersonal(false);
  policyPromise = undefined;
  void loadPolicy().catch(() => undefined);
});

const readEditable = (target: EventTarget | null): string => {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return target.value;
  if (target instanceof HTMLElement && target.isContentEditable) return target.innerText;
  return "";
};

const findEditable = (target: EventTarget | null): Editable | null => {
  if (target instanceof HTMLInputElement && !["text", "search", "url", "email", "tel"].includes(target.type)) return null;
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
      if (editable.selectionStart !== null) {
        editable.setSelectionRange(Math.min(start, editable.value.length), Math.min(end, editable.value.length));
      }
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
    const prototype = editable instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(editable, text);
    editable.focus({ preventScroll: true });
    if (editable.selectionStart !== null) editable.setSelectionRange(text.length, text.length);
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

async function evaluate(text: string, source: ScanSource) {
  const evaluation = await evaluateGuard(await loadPolicy(), destination(), text);
  if (evaluation.decision !== "allow") {
    void send({ type: "AUDIT_EVENT", event: createAuditEvent(evaluation, source) }).catch(() => undefined);
  }
  return evaluation;
}

let closeError: (() => void) | undefined;
function reportError(message = "Guard couldn’t check this draft. Reload the page and try again.") {
  closeError?.();
  closeError = notice(message);
}

// A replay is limited to the synchronous native click/submit chain, never a
// saved prompt or the next user gesture. Enter, click and submit share one path.
let replay: { button: HTMLElement | null; form: HTMLFormElement | null } | undefined;
const sendSelector = "button[aria-label*='Send' i],button[title*='Send' i],button[type='submit'],[role='button'][aria-label*='Send' i]";
function resumeSend(editable: Editable, button?: HTMLElement) {
  const form = editable.closest("form");
  const candidate = button ?? (form ? null : editable.parentElement?.querySelector<HTMLElement>(sendSelector) ?? null);
  replay = { button: candidate, form };
  try {
    if (candidate?.isConnected) candidate.click();
    else if (form) form.requestSubmit();
    else reportError("Guard couldn’t find the send control. Click the site’s Send button.");
  } finally {
    replay = undefined;
  }
}

async function reviewDraft(editable: Editable, source: Exclude<ScanSource, "file">, button?: HTMLElement) {
  const original = readEditable(editable);
  if (!original.trim()) return;
  const version = ++generation;
  dismissReview();
  const path = location.pathname;
  const current = () => version === generation && editable.isConnected && readEditable(editable) === original && path === location.pathname;
  try {
    const evaluation = await evaluate(original, source);
    if (!current()) return;
    if (!requiresIntervention(evaluation)) {
      if (source !== "paste") resumeSend(editable, button);
      return;
    }
    const result = await showReview(evaluation, original, editable, source === "paste" ? "paste" : "send", createFocusRestorer(editable));
    if (!current()) return;
    if (result.action === "apply") replaceEditable(editable, result.replacement);
    if (source !== "paste" && result.action === "override" && evaluation.canOverride) resumeSend(editable, button);
  } catch {
    if (current()) reportError();
  }
}

function intercept(event: Event, editable: Editable | undefined | null, source: "submit" | "keyboard", button?: HTMLElement) {
  if (!editable || !readEditable(editable).trim()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void reviewDraft(editable, source, button);
}

document.addEventListener("paste", event => {
  const editable = findEditable(event.target);
  if (!editable || !event.clipboardData?.getData("text/plain")) return;
  // Let the site's rich editor finish the paste before reading the draft.
  const version = generation;
  setTimeout(() => {
    if (editable.isConnected && generation === version) void reviewDraft(editable, "paste");
  }, 0);
}, true);

const filled = (scope: ParentNode) => Array.from(scope.querySelectorAll<Editable>(
  "textarea,input[type='text'],[contenteditable='true']",
)).reverse().find(candidate => readEditable(candidate).trim());

document.addEventListener("submit", event => {
  if (!(event.target instanceof HTMLFormElement) || replay?.form === event.target) return;
  intercept(event, filled(event.target), "submit");
}, true);

document.addEventListener("click", event => {
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>("button,[role='button']") : null;
  if (!button || replay?.button === button) return;
  const label = [button.getAttribute("aria-label"), button.title, button.textContent].join(" ");
  if (!/\b(send|submit|ask)\b/i.test(label)) return;
  intercept(event, filled(button.closest("form") ?? button.parentElement ?? document), "submit", button);
}, true);

document.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  intercept(event, findEditable(event.target), "keyboard");
}, true);

let replayFile: HTMLInputElement | undefined;
document.addEventListener("change", event => {
  if (!(event.target instanceof HTMLInputElement) || event.target.type !== "file") return;
  const input = event.target;
  if (replayFile === input) return;
  const selection = input.files;
  if (!selection?.length) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const version = ++generation;
  dismissReview();
  void (async () => {
    const transfer = new DataTransfer();
    const current = () => version === generation && input.files === selection && input.isConnected;
    try {
      for (const file of Array.from(selection)) {
        const parsed = await parseLocalDocument(file);
        const evaluation = await evaluate(parsed.text, "file");
        if (!current()) return;
        if (!requiresIntervention(evaluation)) {
          transfer.items.add(file);
          continue;
        }
        const pdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        const result = await showReview(evaluation, parsed.text, input, pdf ? "pdf" : "file", createFocusRestorer(input));
        if (!current()) return;
        if (result.action === "override" && evaluation.canOverride) transfer.items.add(file);
        else if (result.action === "apply") {
          const revised = await evaluateGuard(await loadPolicy(), destination(), result.replacement);
          if (requiresIntervention(revised)) throw new Error("The revised attachment still needs review. Edit it locally and select it again.");
          transfer.items.add(await parsed.createSanitized(result.replacement));
        } else return;
      }
      if (!current()) return;
      input.files = transfer.files;
      replayFile = input;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (error) {
      if (current()) reportError(error instanceof Error ? error.message : "Couldn’t process the attachment locally.");
    } finally {
      replayFile = undefined;
      if (input.files === selection) input.value = "";
    }
  })();
}, true);
