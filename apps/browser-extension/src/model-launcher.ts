import type { Message, Response } from "./messages";

export const bindModelLauncher = (): void => {
  const button = document.querySelector<HTMLButtonElement>("#start-model");
  const status = document.querySelector<HTMLElement>("#model-status");
  if (!button || !status) return;

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Starting…";
    status.textContent = "Loading the model on this device…";
    try {
      const result: Response = await chrome.runtime.sendMessage({ type: "START_LOCAL_MODEL" } satisfies Message);
      status.textContent = result.ok ? "Local model ready." : result.error;
    } catch {
      status.textContent = "Couldn’t start the local model. Reload the extension and try again.";
    } finally {
      button.textContent = "Start local model";
      button.disabled = false;
    }
  });
};
