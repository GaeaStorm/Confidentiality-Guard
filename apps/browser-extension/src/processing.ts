import { icon } from "./icons";
import { getLocalModelAvailability } from "./local-generalizer";

// The diagram describes the available workflow. It is not a record of a particular draft.
export function showProcessing(area: HTMLElement) {
  area.innerHTML = `<div class="flow">
    <div>${icon("laptop")}<strong>Check in browser</strong></div>
    <div>${icon("edit")}<strong>Optional local rewrite</strong></div>
    <div>${icon("check")}<strong>You review and send</strong></div>
  </div>
  <dl class="processing-facts">
    <div><dt>Local model</dt><dd role="status">Checking…</dd></div>
    <div><dt>Cloud AI fallback</dt><dd>None</dd></div>
    <div><dt>Activity history</dt><dd>Metadata only</dd></div>
  </dl>
  <p>Local Lens checks pasted text and send attempts. The site can read text in its editor, even before you send.</p>`;
  const status = area.querySelector("dd")!;
  void getLocalModelAvailability().then(value => {
    if (status.isConnected) status.textContent = value === "available" ? "Available" : "Unavailable";
  });
}
