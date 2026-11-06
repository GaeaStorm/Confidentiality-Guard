import type { FlagHandling, Policy } from "@confidentiality-guard/policy-engine";
import { getLocalModelAvailability, prepareLocalGeneralizer, type LocalModelAvailability } from "./local-generalizer";
import type { Response } from "./messages";

const editor = document.querySelector<HTMLTextAreaElement>("#policy");
const status = document.querySelector<HTMLElement>("#status");
const save = document.querySelector<HTMLButtonElement>("#save");
const flagInputs = Array.from(document.querySelectorAll<HTMLInputElement>("input[name='flag-handling']"));
const modelStatus = document.querySelector<HTMLElement>("#model-status");
const prepareModel = document.querySelector<HTMLButtonElement>("#prepare-model");

const modelCopy: Record<LocalModelAvailability, string> = {
  available: "Ready",
  unavailable: "Local model helper not installed",
};

const renderModelStatus = (availability: LocalModelAvailability): void => {
  if (modelStatus) modelStatus.textContent = modelCopy[availability];
  if (prepareModel) {
    prepareModel.hidden = false;
    prepareModel.disabled = false;
  }
};

void getLocalModelAvailability().then(renderModelStatus);

prepareModel?.addEventListener("click", () => {
  prepareModel.disabled = true;
  if (modelStatus) modelStatus.textContent = "Checking local model server…";
  void prepareLocalGeneralizer().then(renderModelStatus).catch(() => renderModelStatus("unavailable"));
});

const setStatus = (message: string, error = false): void => {
  if (!status) return;
  status.textContent = message;
  status.dataset.error = String(error);
};

void chrome.runtime.sendMessage({ type: "GET_POLICY" }).then((response: Response) => {
  if (!response.ok || !("policy" in response) || !editor) return;
  editor.value = JSON.stringify(response.policy, null, 2);
  const flagHandling = response.policy.flagHandling ?? "can_ignore";
  flagInputs.forEach((input) => { input.checked = input.value === flagHandling; });
  if (response.managed && save) {
    save.disabled = true;
    flagInputs.forEach((input) => { input.disabled = true; });
    setStatus("This policy is managed by your organization.");
  }
});

save?.addEventListener("click", () => {
  try {
    const policy = JSON.parse(editor?.value ?? "") as Policy;
    if (policy.version !== 1 || !Array.isArray(policy.rules)) throw new Error("Expected a version 1 policy with a rules array.");
    policy.flagHandling = (flagInputs.find((input) => input.checked)?.value ?? "can_ignore") as FlagHandling;
    if (editor) editor.value = JSON.stringify(policy, null, 2);
    void chrome.runtime.sendMessage({ type: "SAVE_POLICY", policy }).then((response: Response) => {
      setStatus(response.ok ? "Policy saved." : response.error, !response.ok);
    });
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Invalid policy JSON.", true);
  }
});
