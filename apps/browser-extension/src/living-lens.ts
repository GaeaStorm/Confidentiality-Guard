import { icon } from "./icons";
import { onReviewChange, panel, positionPanel } from "./surface";
import { showProcessing } from "./processing";

type Undo = () => boolean;
const UNDO_WINDOW = 12_000;

// One indicator per tab. Only the short-lived undo callback can retain a draft.
export function createLens() {
  let anchor: HTMLElement | null = null;
  let control: HTMLElement | undefined;
  let lifetime: AbortController | undefined;
  let ready: boolean | undefined;
  let personal = false;
  let busy = false;
  let undo: Undo | undefined;
  let result = "";
  let timer: number | undefined;
  let refresh = () => {};
  function forget() {
    window.clearTimeout(timer);
    undo = undefined;
    result = "";
  }
  function clear() {
    forget();
    refresh();
  }
  function connect(next: HTMLElement | null, button?: HTMLElement) {
    if (next === anchor && control === button) return;
    if (anchor !== next) forget();
    lifetime?.abort();
    anchor = next;
    control = button;
    refresh = () => {};
    if (!next || !next.isConnected) return;
    lifetime = new AbortController();
    const { signal } = lifetime;
    const { host, root } = panel(signal, "local-lens-assistant", `
      <div class="pill glass">
        <button id="indicator" aria-controls="processing" aria-expanded="false">
          ${icon("lens")}<span class="pill-label" aria-live="polite"></span>
          <span class="pill-status"></span>${icon("expand")}
        </button>
        <button id="undo" aria-label="Undo changes" hidden>${icon("undo")} Undo</button>
      </div>
      <section class="glass processing" id="processing" aria-label="Privacy and processing" hidden>
        <div class="between"><strong>Processing on this device</strong>
          <button aria-label="Close processing details">${icon("close")}</button>
        </div>
        <div class="processing-body"></div>
      </section>`);
    host.dataset.pill = "";
    const trigger = root.querySelector<HTMLButtonElement>("#indicator")!;
    const undoButton = root.querySelector<HTMLButtonElement>("#undo")!;
    const label = root.querySelector(".pill-label")!;
    const status = root.querySelector(".pill-status")!;
    const card = root.querySelector<HTMLElement>("#processing")!;
    const close = card.querySelector("button")!;
    let reviewing = false;
    const place = positionPanel(host, null, next, signal, () => connect(null), button);

    function expand(value: boolean) {
      if (value === !card.hidden) return;
      card.hidden = !value;
      trigger.setAttribute("aria-expanded", String(value));
      if (value) showProcessing(card.querySelector(".processing-body")!);
      place();
    }
    refresh = () => {
      host.hidden = reviewing;
      if (reviewing || busy) expand(false);
      const state = busy ? "checking" : undo ? "applied" : result ? "result" :
        ready === false ? "unavailable" : !ready ? "starting" : personal ? "personal" : "active";
      const text = {
        checking: "Reviewing locally…", applied: "Draft updated", result,
        unavailable: "Local Lens unavailable", starting: "Connecting…",
        personal: "Personal mode", active: "Local Lens",
      }[state];
      if (host.dataset.state !== state || label.textContent !== text) {
        host.dataset.state = state;
        label.textContent = text;
        const healthy = state === "active" || state === "applied";
        status.innerHTML = healthy ? icon("check") : state === "personal" || state === "unavailable" ? icon("flag") : "";
        trigger.title = state === "active" ? "Active · Checks on paste and send" :
          state === "personal" ? "Warnings paused · Blocks still apply" :
          state === "unavailable" ? "Reload this page to reconnect" : text;
        trigger.setAttribute("aria-label", text + " · Privacy and processing");
        undoButton.hidden = !undo;
      }
      if (!reviewing) place();
    };
    onReviewChange(signal, value => { reviewing = value; refresh(); });
    trigger.onclick = () => expand(card.hidden);
    close.onclick = () => { expand(false); trigger.focus(); };
    undoButton.onclick = () => {
      const restore = undo;
      if (!restore) return;
      forget();
      result = restore() ? "Original restored" : "Draft changed · Undo unavailable";
      refresh();
      timer = window.setTimeout(clear, 2200);
    };
    document.addEventListener("pointerdown", event => {
      if (event.target !== host) expand(false);
    }, { capture: true, signal });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !card.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        expand(false);
        trigger.focus();
      }
    }, { capture: true, signal });
    root.addEventListener("focusout", () => {
      queueMicrotask(() => { if (!signal.aborted && !root.activeElement) expand(false); });
    });
  }
  return {
    connect, clear,
    ready(value: boolean) { ready = value; refresh(); },
    personal(value: boolean) { personal = value; clear(); },
    busy() { busy = true; clear(); },
    idle() { busy = false; refresh(); },
    applied(restore: Undo) {
      forget();
      busy = false;
      undo = restore;
      timer = window.setTimeout(clear, UNDO_WINDOW);
      refresh();
    },
  };
}
