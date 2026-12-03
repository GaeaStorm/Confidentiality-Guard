import { defaultPolicy, type Policy } from "@confidentiality-guard/policy-engine";
import { evaluateGuard, guardReasons } from "./guard";
import { suggestGeneralizedPrompt } from "./local-generalizer";
import type { Response } from "./messages";
import { bindPlaygroundPdf } from "./playground-pdf";

bindPlaygroundPdf();

const hosts: Record<string, string> = {
  chatgpt: "chatgpt.com",
  clio: "app.clio.com",
  harvey: "app.harvey.ai",
};

const samples: Record<string, string> = {
  clean: "Summarize the public filing and list its major headings.",
  identifiers: "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789.",
  narrative: "Review the attached questionnaire please. It poses 14 questions to offshore offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands and the Isle of Man. We are an Irish company. Can we conduct management activities locally without incurring taxation? Prepare a legal risk assessment of the proposed offshore structure.",
  paraphrase: "Please assess whether our business can direct its affairs from those island offices without a local tax charge.",
  secret: "Synthetic private key marker: -----BEGIN PRIVATE KEY-----",
};

const decisionCopy = {
  allow: { eyebrow: "Safe", title: "No intervention", body: "No configured risk signal was found. This is not a guarantee that the text is non-confidential.", live: "Quiet indicator", action: "" },
  sanitize: { eyebrow: "Details found", title: "Ready to replace", body: "Names and numbers can be scrubbed locally.", live: "One-click replacement", action: "Replace" },
  flag: { eyebrow: "High re-ID risk", title: "Matter may be identifiable", body: "The combination of facts is unusually specific.", live: "Generalize before sending", action: "Generalize" },
  block: { eyebrow: "Blocked", title: "Secret detected", body: "Remove the secret before continuing.", live: "Hard stop", action: "Remove" },
} as const;

let policy: Policy | undefined = defaultPolicy;
const extensionRuntime = typeof chrome === "undefined" ? undefined : chrome.runtime;
if (extensionRuntime && typeof extensionRuntime.sendMessage === "function") {
  void extensionRuntime.sendMessage({ type: "GET_POLICY" }).then((response: Response) => {
    if (response.ok && "policy" in response) {
      policy = response.policy;
      scheduleEvaluation(0);
    }
  });
}

type GuardEvaluation = Awaited<ReturnType<typeof evaluateGuard>>;

let lastEvaluation: GuardEvaluation | undefined;
let debounce: ReturnType<typeof setTimeout> | undefined;
let evaluationSequence = 0;

const replacementFor = (evaluation: GuardEvaluation): string => evaluation.protection.sanitizedText;

const applyReplacement = async (): Promise<void> => {
  const editor = document.querySelector<HTMLTextAreaElement>("#content");
  if (!editor || !lastEvaluation) return;
  if (lastEvaluation.decision === "flag") {
    const action = document.querySelector<HTMLButtonElement>("#live-action");
    const detailAction = document.querySelector<HTMLButtonElement>("#use-sanitized");
    if (action) action.textContent = "Generalizing…";
    if (detailAction) detailAction.textContent = "Generalizing on-device…";
    const suggestion = await suggestGeneralizedPrompt(editor.value);
    if (suggestion.status !== "ready" || !suggestion.text) {
      const help = document.querySelector<HTMLElement>("#replacement-help");
      if (help) help.textContent = suggestion.message;
      if (action) action.textContent = "Generalize";
      if (detailAction) detailAction.textContent = "Generalize on-device";
      return;
    }
    editor.value = suggestion.text;
  } else {
    editor.value = replacementFor(lastEvaluation);
  }
  editor.focus();
  editor.dispatchEvent(new Event("input", { bubbles: true }));
};

const applyAnonymized = (): void => {
  const editor = document.querySelector<HTMLTextAreaElement>("#content");
  if (!editor || !lastEvaluation) return;
  editor.value = lastEvaluation.protection.sanitizedText;
  editor.focus();
  editor.dispatchEvent(new Event("input", { bubbles: true }));
};

const renderIdle = (): void => {
  lastEvaluation = undefined;
  document.querySelector<HTMLElement>("#result")?.classList.add("hidden");
  const live = document.querySelector<HTMLElement>("#live-decision");
  const title = document.querySelector<HTMLElement>("#live-title");
  const summary = document.querySelector<HTMLElement>("#live-summary");
  const action = document.querySelector<HTMLButtonElement>("#live-action");
  if (live) live.dataset.decision = "idle";
  if (title) title.textContent = "Waiting for a prompt";
  if (summary) summary.textContent = "Auto-checks as you type";
  action?.classList.add("hidden");
};

const runEvaluation = async (): Promise<void> => {
  const editor = document.querySelector<HTMLTextAreaElement>("#content");
  const destination = document.querySelector<HTMLSelectElement>("#destination");
  const result = document.querySelector<HTMLElement>("#result");
  const decision = document.querySelector<HTMLElement>("#decision");
  const eyebrow = document.querySelector<HTMLElement>("#decision-eyebrow");
  const summary = document.querySelector<HTMLElement>("#summary");
  const findingsList = document.querySelector<HTMLUListElement>("#findings");
  const signals = document.querySelector<HTMLElement>("#signals");
  const replacementPanel = document.querySelector<HTMLElement>("#sanitized-panel");
  const replacementTitle = document.querySelector<HTMLElement>("#replacement-title");
  const replacementHelp = document.querySelector<HTMLElement>("#replacement-help");
  const replacement = document.querySelector<HTMLTextAreaElement>("#sanitized");
  const replacementAction = document.querySelector<HTMLButtonElement>("#use-sanitized");
  const anonymizeAction = document.querySelector<HTMLButtonElement>("#use-anonymized");
  const live = document.querySelector<HTMLElement>("#live-decision");
  const liveTitle = document.querySelector<HTMLElement>("#live-title");
  const liveSummary = document.querySelector<HTMLElement>("#live-summary");
  const liveAction = document.querySelector<HTMLButtonElement>("#live-action");
  if (!policy || !editor || !destination || !result || !decision || !eyebrow || !summary || !findingsList || !signals || !replacementPanel || !replacementTitle || !replacementHelp || !replacement || !replacementAction || !anonymizeAction || !live || !liveTitle || !liveSummary || !liveAction) return;
  if (!editor.value.trim()) return renderIdle();

  const sequence = ++evaluationSequence;
  live.dataset.decision = "scanning";
  liveTitle.textContent = "Checking locally";
  liveSummary.textContent = "No network access";
  liveAction.classList.add("hidden");
  const service = destination.value;
  const evaluation = await evaluateGuard(policy, { service, host: hosts[service] ?? "example.invalid", path: "/test" }, editor.value);
  if (sequence !== evaluationSequence) return;
  lastEvaluation = evaluation;
  const copy = decisionCopy[evaluation.decision];

  live.dataset.decision = evaluation.decision;
  liveTitle.textContent = copy.title;
  liveSummary.textContent = copy.live;
  liveAction.textContent = copy.action;
  liveAction.classList.toggle("hidden", !copy.action || (evaluation.decision === "block" && evaluation.protection.scrub.report.transformations.length === 0));

  result.classList.remove("hidden");
  result.dataset.decision = evaluation.decision;
  eyebrow.textContent = copy.eyebrow;
  decision.textContent = copy.title;
  summary.textContent = copy.body;

  const tags = [
    ...evaluation.protection.narrative.signals.map((signal) => signal.kind.replaceAll("_", " ")),
    ...evaluation.protection.scrub.report.transformations.map((item) => item.kind.replaceAll("_", " ")),
    ...evaluation.policy.findings.map((finding) => finding.kind.replaceAll("_", " ")),
  ];
  signals.replaceChildren(...Array.from(new Set(tags)).map((tag) => {
    const chip = document.createElement("span");
    chip.textContent = tag;
    return chip;
  }));

  const reasons = guardReasons(evaluation);
  findingsList.replaceChildren(...(reasons.length > 0 ? reasons : ["No configured findings."]).map((reason) => {
    const item = document.createElement("li");
    item.textContent = reason;
    return item;
  }));

  const canReplace = evaluation.decision === "flag" || evaluation.protection.scrub.report.transformations.length > 0;
  replacementPanel.classList.toggle("hidden", !canReplace);
  replacement.value = evaluation.decision === "flag"
    ? "Select Generalize to create a privacy-preserving rewrite with the browser's on-device model."
    : replacementFor(evaluation);
  anonymizeAction.classList.toggle("hidden", evaluation.decision !== "flag" || evaluation.protection.scrub.report.transformations.length === 0);
  if (evaluation.decision === "flag") {
    replacementTitle.textContent = "Generalized prompt";
    replacementHelp.textContent = "Generated locally while preserving legally material facts.";
    replacementAction.textContent = "Generalize on-device";
  } else if (evaluation.decision === "block") {
    replacementTitle.textContent = "Secret removed";
    replacementHelp.textContent = "Review the replacement before another check.";
    replacementAction.textContent = "Use replacement";
  } else {
    replacementTitle.textContent = "Sanitized prompt";
    replacementHelp.textContent = "Identifiers replaced locally.";
    replacementAction.textContent = "Replace & continue";
  }
};

function scheduleEvaluation(delay = 180): void {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => void runEvaluation(), delay);
}

document.querySelector<HTMLTextAreaElement>("#content")?.addEventListener("input", () => scheduleEvaluation());
document.querySelector<HTMLSelectElement>("#destination")?.addEventListener("change", () => scheduleEvaluation(0));
document.querySelector("#live-action")?.addEventListener("click", () => void applyReplacement());
document.querySelector("#use-sanitized")?.addEventListener("click", () => void applyReplacement());
document.querySelector("#use-anonymized")?.addEventListener("click", applyAnonymized);

document.querySelectorAll<HTMLButtonElement>("[data-sample]").forEach((button) => {
  button.addEventListener("click", () => {
    const editor = document.querySelector<HTMLTextAreaElement>("#content");
    const sample = button.dataset.sample;
    if (!editor || !sample) return;
    editor.value = samples[sample] ?? "";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
});

renderIdle();
