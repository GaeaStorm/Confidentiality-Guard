import { getLocalModelAvailability } from "./local-generalizer";
import type { Message, Response } from "./messages";

export function bindModelLauncher() {
  const button = document.querySelector<HTMLButtonElement>("#start-model")!;
  const status = document.querySelector<HTMLElement>("#model-status")!;
  const help = document.querySelector<HTMLElement>("#model-help");
  const set = (label: string, hint = "") => {
    status.textContent = label;
    status.dataset.error = String(!!hint);
    if (help) help.textContent = hint;
    button.hidden = !hint;
    button.disabled = !hint;
  };
  set("Checking…");
  void getLocalModelAvailability().then(value => {
    if (value === "available") set("Available");
    else set("Unavailable", "Standard checks still work. Start the local helper to generalize text.");
  });
  button.onclick = async () => {
    set("Loading on this device…");
    try {
      const result: Response = await chrome.runtime.sendMessage({ type: "START_LOCAL_MODEL" } satisfies Message);
      if (!result.ok) throw new Error(result.error);
      set("Ready");
    } catch {
      set("Unavailable", "Check that the local helper is installed, then reload the extension and try again.");
      button.textContent = "Try again";
    }
  };
}
