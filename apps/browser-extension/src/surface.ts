import theme from "../static/theme.css";
import styles from "../static/intervention.css";
import { bindAppearance } from "./appearance";

const reviews = new EventTarget();
let open = false;
export function setReviewOpen(value: boolean) {
  open = value;
  reviews.dispatchEvent(new Event("change"));
}

export function onReviewChange(signal: AbortSignal, update: (active: boolean) => void) {
  reviews.addEventListener("change", () => update(open), { signal });
  update(open);
}

export function panel(signal: AbortSignal, id: string, template: string) {
  const host = document.createElement("div");
  host.id = id;
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>:host{all:initial}${theme}${styles}</style>${template}`;
  bindAppearance(host, signal);
  document.documentElement.append(host);
  signal.addEventListener("abort", () => host.remove(), { once: true });
  return { host, root };
}

export function positionPanel(host: HTMLElement, handle: HTMLElement | null, anchor: HTMLElement, signal: AbortSignal, disconnect: () => void, control?: HTMLElement) {
  const selection = window.getSelection();
  const range = handle && selection?.rangeCount && anchor.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : undefined;
  let drag: { id: number; x: number; y: number } | undefined;
  let manual = false;
  function move(x: number, y: number) {
    host.style.left = `${Math.max(12, Math.min(x, innerWidth - host.offsetWidth - 12))}px`;
    host.style.top = `${Math.max(12, Math.min(y, innerHeight - host.offsetHeight - 12))}px`;
    host.style.right = host.style.bottom = "auto";
  }
  // Frame the editor and its toolbar as a unit, leaving the draft visible.
  let container = anchor.closest("form, [data-testid='composer'], [data-testid='chat-input-container']");
  if (!container && control) {
    // The nearest ancestor shared with the send button includes the editor's padding.
    container = anchor.parentElement;
    while (container && !container.contains(control)) container = container.parentElement;
  }
  function place() {
    if (signal.aborted) return;
    if (!anchor.isConnected) return disconnect();
    if (host.hidden) return;
    if (manual) return move(host.offsetLeft, host.offsetTop);
    const area = container?.getBoundingClientRect();
    const rect = area?.height && area.height <= innerHeight * .55 ? area : anchor.getBoundingClientRect();
    const w = host.offsetWidth, h = host.offsetHeight;
    if (!handle) {
      const outside = !rect.width || !rect.height || rect.top >= innerHeight || rect.bottom <= 0;
      host.style.visibility = outside ? "hidden" : "visible";
      if (outside) return;
    }
    if (!rect.width || !rect.height) return move(innerWidth - w - 12, innerHeight - h - 12);
    const x = rect.left + (rect.width - w) / 2;
    host.toggleAttribute("data-below", rect.top < h + 24);
    if (rect.top >= h + 24) return move(x, rect.top - h - 12);
    if (innerHeight - rect.bottom >= h + 24) return move(x, rect.bottom + 12);
    if (innerWidth - rect.right >= w + 24) return move(rect.right + 12, rect.top);
    if (rect.left >= w + 24) return move(rect.left - w - 12, rect.top);
    const focus = range?.getBoundingClientRect();
    const y = focus?.height ? focus.top : rect.top + rect.height / 2;
    move(x, y > innerHeight / 2 ? 12 : innerHeight - h - 12);
  }
  if (handle) {
    handle.onpointerdown = event => {
      if (event.button !== 0 || drag || (event.target instanceof Element && event.target.closest("button"))) return;
      drag = { id: event.pointerId, x: event.clientX - host.offsetLeft, y: event.clientY - host.offsetTop };
      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    handle.onpointermove = event => {
      if (drag?.id !== event.pointerId) return;
      manual = true;
      move(event.clientX - drag.x, event.clientY - drag.y);
    };
    handle.onlostpointercapture = () => { drag = undefined; };
  }
  const observer = new ResizeObserver(place);
  observer.observe(host);
  observer.observe(anchor);
  if (container) observer.observe(container);
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  window.addEventListener("resize", place, { signal });
  window.addEventListener("scroll", place, { signal, capture: true });
  place();
  return place;
}
