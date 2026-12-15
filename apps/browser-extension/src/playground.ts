import type { Policy } from "@confidentiality-guard/policy-engine";
import { evaluateGuard, type GuardEvaluation } from "./guard";
import { suggestGeneralizedPrompt } from "./local-generalizer";
import type { Response } from "./messages";
import { bindPlaygroundPdf } from "./playground-pdf";
import { bindAppearance } from "./appearance";
import { icon, mountIcons } from "./icons";
import { describeReview, renderReasons } from "./review";
import { mountRevision, renderRisk } from "./revision-controls";

bindAppearance();
mountIcons();
bindPlaygroundPdf();
const hosts: Record<string, string> = {
  chatgpt: "chatgpt.com",
  claude: "claude.ai",
  clio: "app.clio.com",
  harvey: "app.harvey.ai",
};

const samples: Record<string, string> = {
  clean: "Summarize the public filing and list its major headings.",
  cities: "Review the attached report covering 23 interviews in Warsaw, Prague, Budapest and Vienna concerning an employee whistleblower allegation. Advise counsel on the seven-day deadline for the internal investigation.",
  identifiers: "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789. Draft a follow-up about the seven-day deadline.",
  narrative: "Review the attached questionnaire please. It poses 14 questions to offshore offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands and the Isle of Man. We are an Irish company. Can we conduct management activities locally without incurring taxation? Prepare a legal risk assessment of the proposed offshore structure.",
  paraphrase: "Please assess whether our business can direct its affairs from those island offices without a local tax charge.",
  secret: "Synthetic private key marker: -----BEGIN PRIVATE KEY-----",
};

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const editor = get<HTMLTextAreaElement>("content");
const destination = get<HTMLSelectElement>("destination");
const preview = get("revision");
const feedback = get("feedback");
const details = get<HTMLDetailsElement>("details");
const apply = get<HTMLButtonElement>("apply");
const copy = get<HTMLButtonElement>("copy");
const generalize = get<HTMLButtonElement>("generalize");
const anonymize = get<HTMLButtonElement>("anonymize");
const undo = get<HTMLButtonElement>("undo");
const clear = get<HTMLButtonElement>("clear");
let evaluation: GuardEvaluation | undefined;
let previous: string | undefined;
let revision = "";
let controls: ReturnType<typeof mountRevision> | undefined;
let revisionLocked = false;
let sequence = 0;
let timer: ReturnType<typeof setTimeout>;

function changeDraft(value: string) {
  previous = editor.value;
  editor.value = value;
  editor.focus();
  schedule(0);
}

function status(title: string, summary: string, tone: GuardEvaluation["decision"] | "info" = "info") {
  get("decision").dataset.decision = tone;
  get("badge").innerHTML = icon(tone);
  get("title").textContent = title;
  get("summary").textContent = summary;
}

function empty(text: string) {
  preview.classList.add("empty");
  preview.innerHTML = icon("file");
  preview.append(text);
}

function showRevision(text: string, generated = false) {
  revision = text;
  preview.classList.remove("empty");
  controls?.dispose();
  controls = mountRevision(preview, get("revision-tools"), editor.value, text, generated ? undefined : evaluation,
    (value, locked) => {
      revision = value;
      revisionLocked = locked;
      apply.disabled = copy.disabled = locked || generalize.disabled;
    });
  apply.hidden = false;
  anonymize.hidden = true;
  generalize.classList.remove("primary");
  feedback.textContent = generated ? "Check the facts, deadlines and legal meaning before applying." : "";
  feedback.dataset.error = "false";
}

async function inspect(version: number) {
  try {
    const response: Response = await chrome.runtime.sendMessage({ type: "GET_POLICY" });
    if (!response.ok || !("policy" in response)) throw new Error();
    if (sequence !== version) return;
    const policy: Policy = response.policy;
    const service = destination.value;
    const result = await evaluateGuard(policy, { service, host: hosts[service]!, path: "/test" }, editor.value);
    if (sequence !== version) return;
    evaluation = result;
    const { title, reason, changes, count } = describeReview(result);
    const flagged = result.decision === "flag";
    status(title, reason, result.decision);
    details.hidden = result.decision === "allow";
    renderReasons(get("findings"), result);
    generalize.hidden = !flagged;
    anonymize.hidden = !flagged || !changes;
    if (flagged) {
      renderRisk(get("risk"), result, editor.value);
      empty("Generalize specific facts with the local model.");
      if (changes) feedback.textContent = "Anonymize replaces identifiers only. The combination of facts may still identify the matter.";
    } else if (changes && result.protection.sanitizedText !== editor.value) {
      showRevision(result.protection.sanitizedText);
      feedback.textContent = count;
    } else empty(result.decision === "allow" ? "No changes suggested." : "Edit the original prompt to continue.");
  } catch {
    if (version !== sequence) return;
    empty("No revision available.");
    status("Couldn’t run a check", "Reload the extension and try again.", "block");
  }
}

function schedule(delay = 180) {
  const version = ++sequence;
  clearTimeout(timer);
  controls?.dispose();
  controls = undefined;
  revisionLocked = false;
  get("risk").hidden = true;
  evaluation = undefined;
  get("revision-tools").inert = preview.inert = false;
  apply.disabled = anonymize.disabled = false;
  revision = feedback.textContent = "";
  feedback.dataset.error = "false";
  copy.disabled = true;
  undo.disabled = previous === undefined;
  clear.disabled = !editor.value;
  details.hidden = generalize.hidden = apply.hidden = anonymize.hidden = true;
  details.open = false;
  generalize.disabled = false;
  generalize.classList.add("primary");
  generalize.innerHTML = icon("prompt") + "Generalize details";
  if (!editor.value.trim()) {
    empty("Suggested changes will appear here.");
    status("Ready to check", "Local Lens checks as you type in this workspace.");
    return;
  }
  empty("Checking your draft…");
  status("Checking locally…", "Reviewing identifiers and context.");
  timer = setTimeout(() => void inspect(version), delay);
}

get("prompt-workspace").addEventListener("keydown", event => {
  if (event.key === "Escape" && controls?.escape()) event.preventDefault();
  if (event.key === "Enter" && !event.isComposing && !controls?.editing && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    if (!event.repeat && !apply.hidden) apply.click();
  }
});
editor.oninput = () => { previous = undefined; schedule(); };
destination.onchange = () => schedule(0);
chrome.storage.onChanged.addListener(changes => { if (changes.policy) schedule(0); });
apply.onclick = () => { if (revision) changeDraft(revision); };
clear.onclick = () => changeDraft("");
undo.onclick = () => {
  if (previous === undefined) return;
  editor.value = previous;
  previous = undefined;
  editor.focus();
  schedule(0);
};
anonymize.onclick = () => {
  if (evaluation) showRevision(evaluation.protection.sanitizedText);
};
generalize.onclick = async () => {
  const version = sequence;
  const source = editor.value;
  generalize.disabled = anonymize.disabled = apply.disabled = copy.disabled = true;
  get("revision-tools").inert = preview.inert = true;
  generalize.textContent = "Generalizing…";
  feedback.dataset.error = "false";
  feedback.textContent = "Generating and checking a rewrite on this device…";
  const result = await suggestGeneralizedPrompt(source);
  if (version !== sequence || source !== editor.value) return;
  generalize.disabled = anonymize.disabled = false;
  apply.disabled = copy.disabled = !revision || revisionLocked;
  get("revision-tools").inert = preview.inert = false;
  generalize.textContent = "Try again";
  if (result.status !== "ready" || !result.text || result.text === source) {
    feedback.dataset.error = "true";
    feedback.textContent = result.text === source ? "The draft didn’t change. Try editing it directly." : result.message;
    return;
  }
  showRevision(result.text, true);
};
copy.onclick = async () => {
  const version = sequence;
  try {
    await navigator.clipboard.writeText(revision);
    if (version === sequence) feedback.textContent = "Revision copied to the clipboard.";
  } catch {
    if (version === sequence) feedback.textContent = "Select the revision text to copy it manually.";
  }
};
document.querySelectorAll<HTMLButtonElement>("[data-sample]").forEach(button => {
  button.onclick = () => changeDraft(samples[button.dataset.sample!]!);
});

function changeView(pdf: boolean) {
  get("pdf-workspace").hidden = !pdf;
  get("prompt-workspace").hidden = pdf;
  get("prompt-tab").setAttribute("aria-pressed", String(!pdf));
  get("pdf-tab").setAttribute("aria-pressed", String(pdf));
  get("intro").hidden = pdf || !showIntro;
}
let showIntro = false;
const guide = get<HTMLDialogElement>("guide");
void chrome.storage.local.get("introSeen").then(data => {
  showIntro = !data.introSeen;
  get("intro").hidden = !showIntro || get("prompt-workspace").hidden;
});
function dismissIntro() {
  showIntro = false;
  get("intro").hidden = true;
  void chrome.storage.local.set({ introSeen: true });
}
get("settings").onclick = () => void chrome.runtime.openOptionsPage();
get("prompt-tab").onclick = () => changeView(false);
get("pdf-tab").onclick = () => changeView(true);
get("help").onclick = get("tour").onclick = () => { dismissIntro(); guide.showModal(); };
get("close").onclick = () => guide.close();
get("skip").onclick = dismissIntro;
get("try").onclick = () => {
  guide.close();
  changeView(false);
  changeDraft(samples.identifiers!);
};
schedule();
