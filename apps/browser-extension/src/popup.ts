import { bindAppearance } from "./appearance";
import { icon, mountIcons } from "./icons";
import type { AuditEvent, Response, TabMessage, TabStatus } from "./messages";
import { bindModelLauncher } from "./model-launcher";
import { services, serviceFromHost } from "./review";

bindAppearance();
mountIcons();
bindModelLauncher();

const get = (id: string) => document.getElementById(id)!;
const toggle = get("pause") as HTMLInputElement;
let tabId: number | undefined;
function display(state: string, detail: string, tone: "allow" | "flag" | "block" | "info") {
  get("state").textContent = state;
  get("site").textContent = detail;
  get("tab").dataset.decision = tone;
  get("tab-icon").innerHTML = icon(tone);
  get("personal").hidden = true;
}
function unavailable() {
  display("Local Lens unavailable", "Reload the site to reconnect Local Lens.", "block");
}
async function query(message: TabMessage) {
  if (tabId === undefined) return unavailable();
  toggle.disabled = true;
  try {
    const status: TabStatus = await chrome.tabs.sendMessage(tabId, message);
    if (!status?.active) return unavailable();
    const site = services[status.service] ?? "This site";
    if (status.personal) display("Personal mode", `${site} · Warnings paused. Blocks still apply.`, "flag");
    else display("Local Lens active", site, "allow");
    get("personal").hidden = status.service !== "chatgpt";
    toggle.checked = status.personal;
    toggle.disabled = !status.canPause;
    get("explain").textContent = status.canPause
      ? "Warnings pause until reload. Blocks stay on."
      : "Your policy requires review and changes.";
  } catch { unavailable(); }
}
toggle.onchange = () => void query({ type: "SET_PERSONAL_MODE", enabled: toggle.checked });
void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  if (!tab) return unavailable();
  // Host permissions expose the URL only on covered sites.
  const url = tab.url && new URL(tab.url);
  if (!url || url.protocol !== "https:" || serviceFromHost(url.hostname) === "unknown") {
    return display("Site not covered", "Local Lens checks ChatGPT, Claude, Clio and Harvey.", "info");
  }
  tabId = tab.id;
  return query({ type: "GET_TAB_STATUS" });
}).catch(unavailable);

function relativeTime(timestamp: string) {
  const minutes = Math.floor((Date.now() - Date.parse(timestamp)) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

function renderEvent(event: AuditEvent) {
  const decision = event.guardDecision ?? (event.decision === "warn" ? "flag" : event.decision);
  const item = document.createElement("li");
  item.className = "row";
  item.dataset.decision = decision;
  const badge = document.createElement("span");
  badge.className = "tile";
  badge.innerHTML = icon(decision);
  const body = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = {
    sanitize: "Identifying details found", flag: "Review recommended", allow: "No issues detected", block: "Sharing blocked",
  }[decision];
  const detail = document.createElement("small");
  detail.textContent = `${services[event.service] ?? "Covered site"} · ${event.source === "file" ? "Attachment" : "Prompt"}`;
  const time = document.createElement("time");
  time.dateTime = event.timestamp;
  time.textContent = relativeTime(event.timestamp);
  time.title = new Date(event.timestamp).toLocaleString();
  body.append(title, detail);
  item.append(badge, body, time);
  return item;
}

const history = get("events");
void chrome.runtime.sendMessage({ type: "GET_EVENTS" }).then((response: Response) => {
  if (!response.ok || !("events" in response)) throw new Error();
  if (!response.events.length) {
    const empty = document.createElement("li");
    empty.className = "muted";
    empty.textContent = "No recent findings. Try a sample in the workspace to see how Local Lens works.";
    history.append(empty);
  } else history.replaceChildren(...response.events.slice(0, 5).map(renderEvent));
}).catch(() => { history.textContent = "Activity is unavailable. Reopen Local Lens to try again."; });

get("settings").onclick = () => void chrome.runtime.openOptionsPage();
get("playground").onclick = () => void chrome.tabs.create({ url: chrome.runtime.getURL("playground.html") });
