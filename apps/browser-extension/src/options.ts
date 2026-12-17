import type { Policy } from "@confidentiality-guard/policy-engine";
import { bindAppearance, type Appearance } from "./appearance";
import { mountIcons } from "./icons";
import { bindModelLauncher } from "./model-launcher";
import { parsePolicy } from "./policy-editor";
import type { Response, Message } from "./messages";

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const editor = get<HTMLTextAreaElement>("policy");
const save = get<HTMLButtonElement>("save");
const handling = get<HTMLFieldSetElement>("handling");
const radios = Array.from(handling.querySelectorAll("input"));
const theme = get<HTMLSelectElement>("theme");
const showLens = get<HTMLInputElement>("show-lens");
const opaque = get<HTMLInputElement>("opaque");
const status = get("status");
let managed = true;
let saved = "";
mountIcons();
bindModelLauncher();
bindAppearance(document.documentElement, undefined, value => {
  theme.value = value.theme;
  opaque.checked = value.opaque;
  showLens.checked = value.showLens !== false;
});

theme.onchange = opaque.onchange = showLens.onchange = async () => {
  const appearance: Appearance = { theme: theme.value as Appearance["theme"], opaque: opaque.checked, showLens: showLens.checked };
  try {
    await chrome.storage.local.set({ appearance });
    get("appearance").textContent = "Appearance saved on this device.";
  } catch {
    get("appearance").textContent = "Couldn’t save appearance. Reload Local Lens and try again.";
  }
};
get("workspace").onclick = () => void chrome.tabs.create({ url: chrome.runtime.getURL("playground.html") });

function tell(message: string, error = false) {
  status.textContent = message;
  status.dataset.error = String(error);
}

function sync() {
  try {
    const policy = parsePolicy(editor.value);
    radios.forEach(radio => { radio.checked = radio.value === (policy.flagHandling ?? "must_adjust"); });
    handling.disabled = managed;
    const dirty = JSON.stringify(policy) !== saved;
    save.disabled = managed || !dirty;
    tell(managed ? "Managed by your organization." : dirty ? "Unsaved policy changes" : "No unsaved changes");
  } catch (error) {
    handling.disabled = save.disabled = true;
    tell(error instanceof Error ? error.message : "Invalid JSON.", true);
  }
}
async function load() {
  try {
    const response: Response = await chrome.runtime.sendMessage({ type: "GET_POLICY" });
    if (!response.ok || !("policy" in response)) throw new Error();
    managed = response.managed;
    get("managed").textContent = managed ? "Organization managed" : "Local policy";
    editor.readOnly = managed;
    editor.value = JSON.stringify(response.policy, null, 2);
    saved = JSON.stringify(response.policy);
    sync();
  } catch {
    tell("Couldn’t load policy. Reload Local Lens and try again.", true);
  }
}
void load();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "managed" && changes.policy) void load();
});
editor.oninput = sync;
radios.forEach(radio => {
  radio.onchange = () => {
    const policy = parsePolicy(editor.value);
    policy.flagHandling = radio.value as NonNullable<Policy["flagHandling"]>;
    editor.value = JSON.stringify(policy, null, 2);
    sync();
  };
});
save.onclick = async () => {
  if (managed) return;
  save.disabled = handling.disabled = editor.readOnly = true;
  try {
    const policy = parsePolicy(editor.value);
    const result: Response = await chrome.runtime.sendMessage({ type: "SAVE_POLICY", policy } satisfies Message);
    if (!result.ok) throw new Error(result.error);
    saved = JSON.stringify(policy);
    editor.value = JSON.stringify(policy, null, 2);
    tell("Policy saved.");
  } catch (error) {
    save.disabled = managed;
    tell(error instanceof Error ? error.message : "Couldn’t save policy.", true);
  } finally {
    handling.disabled = editor.readOnly = managed;
  }
};
