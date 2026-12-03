import type { AuditEvent, Response } from "./messages";
import { bindModelLauncher } from "./model-launcher";

bindModelLauncher();

const eventCopy = (event: AuditEvent): { title: string; outcome: string } => {
  const decision = event.guardDecision ?? event.decision;
  if (decision === "sanitize") return { title: "Names + IDs", outcome: "Scrubbed" };
  if (decision === "flag") return { title: "Matter pattern", outcome: "Flagged" };
  if (decision === "block") return { title: "Credential", outcome: "Blocked" };
  return { title: "Prompt", outcome: "Safe" };
};

const renderEvent = (event: AuditEvent): HTMLElement => {
  const item = document.createElement("li");
  const decision = event.guardDecision ?? event.decision;
  item.className = `event event--${decision}`;
  const title = document.createElement("strong");
  const copy = eventCopy(event);
  title.textContent = copy.title;
  const detail = document.createElement("span");
  detail.textContent = `${copy.outcome} · ${event.service}`;
  item.append(title, detail);
  return item;
};

void chrome.runtime.sendMessage({ type: "GET_EVENTS" }).then((response: Response) => {
  const list = document.querySelector<HTMLUListElement>("#events");
  const count = document.querySelector<HTMLElement>("#event-count");
  if (!list) return;
  if (!response.ok || !("events" in response) || response.events.length === 0) {
    const empty = document.createElement("li");
    empty.className = "events-empty";
    empty.textContent = "No events yet";
    list.replaceChildren(empty);
    if (count) count.textContent = "";
    return;
  }
  const events = response.events.slice(0, 5);
  list.replaceChildren(...events.map(renderEvent));
  if (count) count.textContent = String(events.length);
});

document.querySelector("#settings")?.addEventListener("click", () => chrome.runtime.openOptionsPage());
document.querySelector("#playground")?.addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("playground.html") });
});
