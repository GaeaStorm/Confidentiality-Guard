import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { PDFDocument } from "pdf-lib";

const dist = fileURLToPath(new URL("../dist", import.meta.url));
const identifiers = "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789. The deadline is seven days.";
const secret = "Synthetic private key marker: -----BEGIN PRIVATE KEY-----";
const narrative = "Review the attached report covering 23 interviews in Warsaw, Prague, Budapest and Vienna concerning an employee whistleblower allegation.";
const rewrite = "Review the employee investigation in multiple European cities.";
const panel = "#confidentiality-guard-intervention";
let context, worker, base, site, popup, options, lab;
const errors = [];

async function page(url) {
  const current = await context.newPage();
  current.on("pageerror", e => errors.push(e.message));
  await current.goto(url);
  return current;
}

async function shot(current, name, selector) {
  if (!process.env.GUARD_SCREENSHOTS) return;
  await (selector ? current.locator(selector) : current).screenshot({
    path: `${process.env.GUARD_SCREENSHOTS}/${name}.png`, animations: "disabled", ...(!selector && { fullPage: true }),
  });
}

before(async () => {
  context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, reducedMotion: "reduce",
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
  context.setDefaultTimeout(5000);
  // All destination pages are synthetic. No real site or AI service is contacted.
  await context.route(/^https?:/, route => route.fulfill({ contentType: "text/html", body: `
    <style>body { background: #f5f7fa; font: 16px system-ui; }
      form { position: fixed; bottom: 8%; left: 24%; width: 52%; }
      textarea { width: 100%; height: 96px; border-radius: 16px; padding: 14px; font: inherit; }
      button { margin-top: 6px; }</style>
    <form><textarea aria-label="Draft"></textarea><button>Send</button></form>
    <input type="file" multiple>
    <script>
      window.sent = []; window.files = [];
      document.querySelector("form").onsubmit = event => {
        event.preventDefault(); sent.push(document.querySelector("textarea").value);
      };
      document.querySelector("input").onchange = async event => {
        for (const file of event.target.files) files.push(await file.text());
      };
    </script>` }));
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  base = new URL(".", worker.url()).href;
  // Simulate native replies in the ephemeral worker. No model installation is required.
  await worker.evaluate(text => {
    globalThis.model = "ready";
    chrome.runtime.connectNative = () => {
      let reply;
      return {
        onMessage: { addListener(fn) { reply = fn; } },
        onDisconnect: { addListener() {} },
        postMessage(request) {
          const system = request.messages?.[0]?.content ?? "";
          const answer = system.includes("You audit") ? "PASS" : system.includes("You rewrite") ? text : "[]";
          setTimeout(() => reply({ id: request.id, ok: globalThis.model !== "offline", loaded: true, text: answer }),
            globalThis.model === "slow" ? 180 : 0);
        },
      };
    };
  }, rewrite);
  options = await page(base + "options.html");
  lab = await page(base + "playground.html");
  popup = await page(base + "popup.html");
  site = await page("https://chatgpt.com/");
});

after(async () => {
  await context?.close();
  assert.deepEqual(errors, []);
});

async function waitText(current, selector, text) {
  await current.locator(selector).filter({ hasText: text }).first().waitFor();
}

// Drive the private overlay via Chromium's accessibility tree and real mouse input.
// No test-only API or open shadow root is exposed by the extension.
async function overlayText(text) {
  const session = await context.newCDPSession(site);
  try {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    return nodes.some(n => n.role?.value === "StaticText" && n.name?.value.includes(text));
  } finally {
    await session.detach();
  }
}

async function overlayButton(label, click = true, role = "button") {
  const session = await context.newCDPSession(site);
  try {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const node = nodes.find(n => n.role?.value === role && n.name?.value === label);
    if (!click) return !!node;
    assert.ok(node, `Missing ${label}: ${nodes.map(n => n.name?.value).filter(Boolean).join(" | ")}`);
    // Expanding a disclosure can reposition the floating panel above the composer.
    await site.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const { model } = await session.send("DOM.getBoxModel", { backendNodeId: node.backendDOMNodeId });
    const [x, y, , , right, bottom] = model.border;
    if (click === "hold") {
      await site.mouse.move((x + right) / 2, (y + bottom) / 2);
      await site.mouse.down();
    } else await site.mouse.click((x + right) / 2, (y + bottom) / 2);
  } finally {
    await session.detach();
  }
}
const sent = () => site.evaluate(() => window.sent);
const draft = () => site.locator("textarea");
async function review(value, trigger = "click") {
  await draft().fill(value);
  if (trigger === "click") await site.locator("button").click();
  else if (trigger === "submit") await site.locator("form").evaluate(form => form.requestSubmit());
  else await draft().press("Enter");
  await site.locator(panel).waitFor();
}
async function closed() {
  await site.locator(panel).waitFor({ state: "detached" });
}
async function refreshPopup() {
  await site.bringToFront();
  await popup.reload();
  await waitText(popup, "#state", "Local Lens active");
}

test("Local Lens wordmark and bundled toolbar icons", async () => {
  for (const current of [popup, options, lab]) {
    assert.match(await current.title(), /^Local Lens\b/);
    const lines = current.locator(".brand .wordmark > span");
    assert.deepEqual(await lines.allTextContents(), ["Local", "Lens"]);
    const [first, last] = await Promise.all([lines.first().boundingBox(), lines.last().boundingBox()]);
    assert.ok(first && last && last.y >= first.y + first.height - 1 && Math.abs(last.x - first.x) < 1,
      `Expected a left-aligned stack on ${current.url()}`);
    assert.equal(await current.locator(".brand svg.lens circle").count(), 2);
  }
  assert.ok(await popup.getByRole("heading", { name: "Local Lens", exact: true }).isVisible());
  const manifest = await popup.evaluate(() => chrome.runtime.getManifest());
  assert.equal(manifest.name, "Local Lens");
  assert.equal(manifest.action.default_title, "Local Lens");
  assert.deepEqual(manifest.action.default_icon, manifest.icons);
  for (const size of [16, 32, 48, 128]) {
    assert.equal(manifest.icons[size], `lens-${size}.png`);
    const dimensions = await popup.evaluate(async path => {
      const img = new Image();
      img.src = chrome.runtime.getURL(path);
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, manifest.icons[size]);
    assert.deepEqual(dimensions, [size, size]);
  }
});

test("paste, collapse, drag, focus restoration and review before sending", async () => {
  await draft().fill(identifiers);
  await draft().evaluate(el => {
    el.focus();
    el.setSelectionRange(8, 14);
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", el.value);
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData }));
  });
  await site.locator(panel).waitFor();
  const box = await site.locator(panel).boundingBox();
  assert.ok(box.y + box.height <= (await draft().boundingBox()).y);
  await site.mouse.move(box.x + 80, box.y + 26);
  await site.mouse.down();
  await site.mouse.move(230, 110);
  await site.mouse.up();
  assert.ok((await site.locator(panel).boundingBox()).x < 230);
  await overlayButton("Collapse review");
  await site.locator(panel + "[data-mini]").waitFor();
  await overlayButton("Show Local Lens review");
  await site.keyboard.press("Escape");
  await closed();
  assert.equal(await draft().evaluate(el => el.selectionStart), 8);
  assert.equal(await draft().inputValue(), identifiers);
  await review(identifiers);
  await shot(site, "warning");
  await overlayButton("Apply changes");
  await closed();
  assert.deepEqual(await sent(), []);
  const revised = await draft().inputValue();
  assert.ok(!revised.includes("Jordan") && revised.includes("seven days"));
  await draft().press("Enter");
  await site.waitForFunction(() => window.sent.length === 1);
  assert.deepEqual(await sent(), [revised]);
});

test("form submit, hard blocks, generalization preview and stale responses", async () => {
  await review(secret, "submit");
  assert.equal(await overlayButton("More options", false), false);
  await site.keyboard.press("Escape");
  await review(narrative, "Enter");
  await worker.evaluate(() => { globalThis.model = "slow"; });
  await overlayButton("Generalize details");
  await overlayButton("More options");
  assert.equal(await overlayButton("Send original once", false), true);
  const deadline = Date.now() + 4000;
  while (!(await overlayButton("Apply changes", false)) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(await overlayButton("Send original once", false), false);
  assert.equal(await draft().inputValue(), narrative);
  await overlayButton("Apply changes");
  await closed();
  assert.equal(await draft().inputValue(), rewrite);
  assert.equal((await sent()).length, 1);
  await worker.evaluate(() => { globalThis.model = "slow"; });
  await review(narrative);
  await overlayButton("Generalize details");
  await draft().fill("New draft");
  await closed();
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(await draft().inputValue(), "New draft");
  await worker.evaluate(() => { globalThis.model = "ready"; });
  await review(identifiers);
  await overlayButton("More options");
  await overlayButton("Send original once");
  await site.waitForFunction(() => window.sent.length === 2);
  await review(identifiers);
  await site.keyboard.press("Escape");
  assert.equal((await sent()).length, 2);
});

test("popup status, temporary personal mode and policy enforcement", async () => {
  await refreshPopup();
  await waitText(popup, "#events", "Identifying details found");
  await shot(popup, "popup", "body");
  await popup.locator("#pause").evaluate(toggle => toggle.click());
  await waitText(popup, "#state", "Personal mode");
  await draft().fill(identifiers);
  await draft().press("Enter");
  await site.waitForFunction(() => window.sent.length === 3);
  await review(secret);
  assert.equal(await overlayButton("More options", false), false);
  await site.keyboard.press("Escape");
  await overlayButton("Resume");
  await review(identifiers);
  await site.keyboard.press("Escape");
  await refreshPopup();
  await popup.locator("#pause").evaluate(toggle => toggle.click());
  await waitText(popup, "#state", "Personal mode");
  await site.reload();
  await refreshPopup();
  assert.equal(await popup.isChecked("#pause"), false);
  await popup.locator("#pause").evaluate(toggle => toggle.click());
  await waitText(popup, "#state", "Personal mode");
  await options.check("[value=must_adjust]");
  await options.click("#save");
  await waitText(options, "#status", "Policy saved");
  await refreshPopup();
  assert.equal(await popup.isDisabled("#pause"), true);
  await review(identifiers);
  assert.equal(await overlayButton("More options", false), false);
  await site.keyboard.press("Escape");
  await options.check("[value=can_ignore]");
  await options.click("#save");
  await waitText(options, "#status", "Policy saved");
});

test("attachment revision, blocked file, metadata-only history", async () => {
  const file = site.locator("input");
  await file.setInputFiles({ name: "synthetic-witness.txt", mimeType: "text/plain", buffer: Buffer.from(identifiers) });
  await site.locator(panel).waitFor();
  await overlayButton("Attach revised copy");
  await site.waitForFunction(() => window.files.length === 1);
  assert.ok(!(await site.evaluate(() => window.files[0])).includes("Jordan"));
  await file.setInputFiles({ name: "synthetic-key.txt", mimeType: "text/plain", buffer: Buffer.from(secret) });
  await site.locator(panel).waitFor();
  assert.equal(await overlayButton("More options", false), false);
  await site.keyboard.press("Escape");
  await closed();
  assert.equal(await site.evaluate(() => window.files.length), 1);
  const history = await worker.evaluate(async () => (await chrome.storage.local.get("auditEvents")).auditEvents);
  assert.ok(history.some(event => event.source === "file" && event.guardDecision === "block"));
  assert.doesNotMatch(JSON.stringify(history), /Jordan|Rivera|123-45|synthetic-|BEGIN PRIVATE|Warsaw/);
});

test("prompt views, local model errors, undo and settings", async () => {
  await lab.bringToFront();
  await lab.click("#tour");
  await lab.click("#try");
  await waitText(lab, "#title", "Identifying details");
  assert.deepEqual(await lab.locator("mark").allTextContents(), ["<name1>", "(000) 000-0001", "000-00-0001"]);
  await shot(lab, "workspace");
  await lab.selectOption("#destination", "claude");
  await waitText(lab, "#title", "Identifying details");
  await lab.click("#apply");
  await waitText(lab, "#title", "No issues detected");
  await lab.click("#undo");
  await waitText(lab, "#title", "Identifying details");
  await lab.selectOption("#destination", "chatgpt");
  await lab.click("[data-sample=secret]");
  await waitText(lab, "#title", "Sending blocked");
  await lab.click("[data-sample=cities]");
  await waitText(lab, "#title", "This matter");
  await worker.evaluate(() => { globalThis.model = "offline"; });
  await lab.click("#generalize");
  await waitText(lab, "#feedback", "helper");
  await worker.evaluate(() => { globalThis.model = "slow"; });
  await lab.click("#generalize");
  await lab.fill("#content", "New draft");
  await waitText(lab, "#title", "No issues detected");
  await new Promise(resolve => setTimeout(resolve, 700));
  assert.equal(await lab.inputValue("#content"), "New draft");
  assert.equal(await lab.isVisible("#apply"), false);
  await worker.evaluate(() => { globalThis.model = "ready"; });
  await options.bringToFront();
  await options.selectOption("#theme", "dark");
  await lab.waitForSelector("html[data-theme=dark]");
  await options.check("#opaque");
  await lab.waitForSelector("html[data-opaque]");
  await shot(options, "settings");
  await options.click("#advanced summary");
  await options.fill("#policy", "{}");
  assert.equal(await options.isDisabled("#save"), true);
  await options.reload();
  await options.uncheck("#opaque");
  await lab.click("[data-sample=identifiers]");
  await waitText(lab, "#title", "Identifying details");
  await shot(lab, "dark");
  await options.selectOption("#theme", "light");
});

test("PDF review, conflicts, region history, zoom, verification and export", async () => {
  await lab.bringToFront();
  await lab.click("#pdf-tab");
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([612, 792]);
  first.drawText("Sample financial report", { x: 54, y: 730, size: 24 });
  first.drawText("Contact: finance@example.com", { x: 54, y: 684, size: 15 });
  first.drawText("Net revenue       $125,000", { x: 54, y: 640, size: 15 });
  const second = pdf.addPage([612, 792]);
  second.drawText("Acme Corp", { x: 54, y: 700, size: 16 });
  second.drawText("Contact: finance@example.com", { x: 54, y: 640, size: 15 });
  await lab.fill("#pdf-task", "Net revenue");
  const bytes = await pdf.save();
  await lab.locator("#pdf-drop").evaluate((el, input) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(input)], "sample.pdf", { type: "application/pdf" }));
    el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  }, [...bytes]);
  await waitText(lab, "#pdf-status", "2 pages ready");
  await waitText(lab, "#pdf-next-step", "Confirm your review");
  assert.ok(await lab.isDisabled("#pdf-export"));
  assert.equal(await lab.innerText("#pdf-summary"), "2 changes across all 2 pages");
  const compare = lab.locator("#pdf-compare");
  const marks = lab.locator("#pdf-marks");
  await compare.focus();
  await lab.keyboard.down("Space");
  assert.equal(await marks.isVisible(), false);
  await lab.keyboard.up("Space");
  assert.ok(await marks.isVisible());
  await compare.hover();
  await lab.mouse.down();
  assert.equal(await compare.getAttribute("aria-pressed"), "true");
  await lab.mouse.move(10, 10);
  await lab.mouse.up();
  assert.ok(await marks.isVisible());
  const entry = lab.locator("#pdf-terms label").filter({ hasText: "finance@example.com" }).locator("input");
  await entry.uncheck();
  assert.equal(await lab.innerText("#pdf-summary"), "No changes selected");
  assert.ok(await lab.isDisabled("#pdf-export"));
  await entry.check();
  await lab.locator("#pdf-next").click();
  await lab.waitForSelector("#pdf-prev:enabled");
  assert.equal(await lab.inputValue("#pdf-page"), "1");
  await lab.getByRole("button", { name: /Find finance/ }).click();
  await lab.waitForSelector(".pdf-target");
  assert.equal(await lab.inputValue("#pdf-page"), "0");
  await lab.click("#pdf-plus");
  assert.equal(await lab.innerText("#pdf-zoom"), "125%");
  await lab.click("#pdf-fit");
  assert.equal(await lab.innerText("#pdf-zoom"), "100%");
  await lab.selectOption("#pdf-mode", "protect");
  const stage = lab.locator("#pdf-stage");
  await stage.focus();
  for (const key of ["Enter", "ArrowRight", "ArrowDown", "Enter", "Escape"]) await stage.press(key);
  await lab.click("#pdf-undo");
  await lab.click("#pdf-redo");
  await lab.click("#pdf-undo");
  await lab.locator(".is-substituted").first().scrollIntoViewIfNeeded();
  const match = await lab.locator(".is-substituted").first().boundingBox();
  await lab.mouse.move(match.x - 2, match.y - 2);
  await lab.mouse.down();
  await lab.mouse.move(match.x + 30, match.y + 12);
  await lab.mouse.up();
  await waitText(lab, "#pdf-conflict", "overlaps");
  await lab.check("#pdf-confirm");
  assert.ok(await lab.isDisabled("#pdf-export"));
  await lab.click("#pdf-undo");
  assert.equal(await lab.isChecked("#pdf-confirm"), false);
  assert.equal(await lab.innerText("#pdf-conflict"), "");
  await lab.check("#pdf-confirm");
  await lab.evaluate(() => { scrollTo(0, 0); document.querySelector("#pdf-viewport").scrollTop = 0; });
  const viewport = await lab.locator("#pdf-viewport").boundingBox();
  const controls = await lab.locator(".pdf-export").boundingBox();
  assert.ok(viewport.y + viewport.height <= controls.y);
  await shot(lab, "pdf");
  const downloaded = lab.waitForEvent("download", { timeout: 12000 });
  await lab.click("#pdf-export");
  const outcome = await downloaded;
  assert.equal(outcome.suggestedFilename(), "anonymized-report.pdf");
  await waitText(lab, "#pdf-status", "Protected text passed verification");
  await waitText(lab, "#pdf-next-step", "Export verified");
  await entry.uncheck();
  assert.equal(await lab.isChecked("#pdf-confirm"), false);
  assert.doesNotMatch(await lab.innerText("#pdf-status"), /verification/);
  await lab.click("#pdf-settings");
  const blank = await PDFDocument.create();
  blank.addPage();
  await lab.setInputFiles("#pdf-file", { name: "scanned.pdf", mimeType: "application/pdf", buffer: Buffer.from(await blank.save()) });
  await waitText(lab, "#pdf-status", "no searchable text");
  assert.equal(await lab.isVisible("#pdf-review"), false);
});

test("site coverage, responsive layout, forced colors and long prompts", async () => {
  await popup.bringToFront();
  await popup.reload();
  await waitText(popup, "#state", "Site not covered");
  for (const url of ["https://app.clio.com/", "https://app.harvey.ai/"]) {
    await site.goto(url);
    await refreshPopup();
    assert.equal(await popup.isVisible("#pause"), false);
    await review(secret);
    await site.keyboard.press("Escape");
  }
  await site.setViewportSize({ width: 340, height: 440 });
  await site.emulateMedia({ forcedColors: "active" });
  await review(identifiers + " Review these terms.".repeat(200));
  const rect = await site.locator(panel).boundingBox();
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 340 && rect.y + rect.height <= 440);
  await site.keyboard.press("Escape");
  for (const current of [options, lab]) {
    await current.setViewportSize({ width: 340, height: 640 });
    assert.ok(await current.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await lab.click("#prompt-tab");
  await lab.fill("#content", "Review " + "a".repeat(500));
  await waitText(lab, "#title", "No issues detected");
  assert.ok(await lab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(lab, "narrow");
});

test("rich composer, keyboard-only apply and fresh evaluation of edited text", async () => {
  await site.setViewportSize({ width: 1200, height: 860 });
  await site.emulateMedia({ forcedColors: "none", colorScheme: "dark" });
  await options.selectOption("#theme", "system");
  await site.goto("https://chatgpt.com/");
  await site.evaluate(() => {
    const el = document.createElement("div");
    el.contentEditable = "true";
    el.setAttribute("role", "textbox");
    document.querySelector("textarea").replaceWith(el);
    document.querySelector("form").onsubmit = event => { event.preventDefault(); sent.push(el.innerText); };
    document.body.style.cssText = "background:#18191b; color:white";
  });
  const rich = site.getByRole("textbox");
  await rich.fill(identifiers);
  await rich.press("Enter");
  await site.locator(panel + "[data-theme=dark]").waitFor();
  await site.keyboard.press("Enter");
  await closed();
  assert.doesNotMatch(await rich.innerText(), /Jordan/);
  assert.deepEqual(await sent(), []);
  await rich.fill(secret);
  await rich.press("Enter");
  await site.locator(panel).waitFor();
  assert.equal(await overlayButton("More options", false), false);
  await site.keyboard.press("Escape");
  await closed();
  assert.deepEqual(await sent(), []);
  await rich.fill("Summarize this public filing.");
  await rich.press("Enter");
  await site.waitForFunction(() => window.sent.length === 1);
  assert.deepEqual(await sent(), ["Summarize this public filing."]);
});

// Simulated destination pages. Keep the editor, hidden mirror and toolbar in
// separate branches of the DOM, as they are in rich web composers.
for (const service of ["Claude", "ChatGPT"]) {
  test(`${service} · nested composer, local review and explicit submit`, async () => {
    const claude = service === "Claude";
    const scheme = claude ? "light" : "dark";
    const container = claude ? "section" : "form";
    const url = claude ? "https://claude.ai/new" : "https://chatgpt.com/";
    await site.setViewportSize({ width: 1160, height: 780 });
    await site.emulateMedia({ colorScheme: scheme, forcedColors: "none" });
    await options.selectOption("#theme", "system");
    await site.goto(url);
    await site.evaluate(({ container, claude, service }) => {
      document.body.innerHTML = `
        <style>
          * { box-sizing: border-box }
          body { margin: 0; font: 16px/1.55 system-ui; background: #faf9f5; color: #292823;
            --surface:#fff; --bubble:#efeee8; --line:#dddcd7; --muted:#6a6864; --accent:#c86342 }
          @media (prefers-color-scheme: dark) {
            body { background:#212121; color:#f4f4f4; --bubble:#333; --line:#414141;
              --surface:#303030; --muted:#aaa; --accent:#fafafa }
          }
          header, .tools { display:flex; gap:15px; align-items:center }
          header { padding:18px 26px; font-size:18px; font-weight:600; letter-spacing:-.4px }
          input { margin-left:auto; width:170px; border:1px solid var(--line); border-radius:24px;
            padding:8px 14px; background:transparent; color:inherit; font:14px system-ui }
          main, .composer { width: min(740px, 90vw); margin: 0 auto }
          .question { margin:28px 0 30px auto; width:fit-content; background:var(--bubble); border-radius:22px; padding:10px 18px }
          .answer { max-width: 620px; font: ${claude ? "19px/1.5 Georgia" : "16px/1.6 system-ui"} }
          .composer { position:fixed; inset:auto 0 46px; border-radius:24px; background:var(--surface);
            border:1px solid var(--line); box-shadow:0 5px 18px #0000000c; padding:17px 18px 12px }
          .ProseMirror { padding:0 3px; min-height:68px; outline:0 }
          button { cursor:pointer; margin:0; background:none; border:0; font:inherit; color:var(--muted) }
          .submit { display:grid; place-items:center; width:34px; height:34px; color:${claude ? "white" : "#171717"};
            background:var(--accent); border-radius:${claude ? "10px" : "50%"} }
          .tools { justify-content:space-between; font-size:13px; color:var(--muted) }
          .tools span { font-size:24px; line-height:1 }
          footer { position:fixed; bottom:12px; width:100%; text-align:center; color:var(--muted); font-size:12px }
        </style>
        <header>${service}<input type="search" aria-label="Search chats" placeholder="Search chats"></header>
        <main>
          <div class="question">What should I include in a witness follow-up?</div>
          <div class="answer">Keep it brief. Confirm the best contact number, explain the next step and include the response deadline.</div>
          <${container} class="composer">
            <div><div><div class="ProseMirror" contenteditable="true" role="textbox"
              ${claude ? 'data-testid="chat-input"' : 'id="prompt-textarea"'}></div></div></div>
            <textarea hidden>Outdated editor mirror</textarea>
            <div class="tools">
              <span>＋</span>
              <div>
                <button class="submit" ${claude ? 'type="button" aria-label="Send message"' : 'type="submit" data-testid="send-button" aria-label="Send prompt"'}>
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M10 17V3m-6 6 6-6 6 6"/>
                  </svg>
                </button>
              </div>
            </div>
          </${container}>
        </main>
        <footer>Sample conversation · <button type="button">Send feedback</button></footer>`;
      const submit = event => {
        event.preventDefault();
        window.sent.push(document.querySelector(".ProseMirror").innerText);
      };
      if (claude) document.querySelector(".submit").onclick = submit;
      else document.querySelector("form").onsubmit = submit;
      document.querySelector("footer button").onclick = () => { window.feedbackOpened = true; };
    }, { container, claude, service });
    await refreshPopup();
    await waitText(popup, "#site", service);
    assert.equal(await popup.isVisible("#pause"), !claude);

    const rich = site.getByRole("textbox");
    const send = site.locator(".submit");
    const example = "Witness Jordan Rivera can be reached at (212) 555-0198. Draft a follow-up about the seven-day deadline.";
    await rich.fill(example);
    await site.getByRole("button", { name: "Send feedback" }).click();
    assert.equal(await site.evaluate(() => window.feedbackOpened), true);
    const search = site.getByRole("searchbox");
    await search.fill(example);
    await search.evaluate(el => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", el.value);
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData }));
    });
    await search.press("Enter");
    await search.clear();
    assert.deepEqual(await sent(), []);
    assert.equal(await site.locator(panel).count(), 0);

    const lens = "#local-lens-assistant";
    await site.locator(lens + "[data-state=active]").waitFor();
    await shot(site, claude ? "claude-idle" : "chatgpt-idle");
    await overlayButton("Local Lens · Privacy and processing");
    assert.equal(await overlayText("Metadata only"), true);
    assert.equal(await overlayText("Available"), true);
    await shot(site, claude ? "claude-privacy" : "chatgpt-privacy");
    await site.keyboard.press("Escape");
    await rich.focus();
    await rich.evaluate(el => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", el.innerText);
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData }));
    });
    await site.locator(`${panel}[data-theme=${scheme}]`).waitFor();
    const box = await site.locator(panel).boundingBox();
    const composer = await site.locator(".composer").boundingBox();
    assert.ok(box.y + box.height <= composer.y - 10, "Leave a gap above the entire composer");
    await shot(site, claude ? "claude-light" : "chatgpt-dark");
    if (!claude) {
      await options.selectOption("#theme", "light");
      await site.locator(panel + "[data-appearance=light]").waitFor();
      await shot(site, "chatgpt-silver");
      await options.check("#opaque");
      await site.locator(panel + "[data-opaque]").waitFor();
      await options.uncheck("#opaque");
      await options.selectOption("#theme", "system");
      await site.locator(panel + "[data-appearance=system]:not([data-opaque])").waitFor();
    }
    assert.equal(await site.locator(lens).isVisible(), false);
    assert.equal(await overlayText("In both drafts"), true);
    await overlayButton("Hold to compare original", "hold");
    assert.equal(await overlayText("Showing original"), true);
    assert.equal(await overlayText("<name1>"), false);
    await site.mouse.up();
    assert.equal(await overlayText("<name1>"), true);
    await overlayButton("Privacy and processing");
    assert.equal(await overlayText("Cloud AI fallback"), true);
    await site.keyboard.press("Escape");
    await overlayButton("Review details");
    await site.keyboard.press("Escape");
    await overlayButton("Collapse review");
    await site.locator(panel + "[data-mini]").waitFor();
    await shot(site, claude ? "claude-mini" : "chatgpt-mini");
    await overlayButton("Show Local Lens review");
    await site.keyboard.press(claude ? "Meta+Enter" : "Control+Enter");
    await closed();
    assert.deepEqual(await sent(), []);
    assert.doesNotMatch(await rich.innerText(), /Jordan|555-0198/);
    assert.match(await rich.innerText(), /seven-day deadline/);
    assert.equal(await site.locator("textarea").inputValue(), "Outdated editor mirror");

    await site.locator(lens + "[data-state=applied]").waitFor();
    await shot(site, claude ? "claude-undo" : "chatgpt-undo");
    await overlayButton("Undo changes");
    assert.equal(await rich.innerText(), example);
    assert.deepEqual(await sent(), []);
    await send.click();
    await site.locator(panel).waitFor();
    await overlayButton("<name1>");
    await site.keyboard.insertText("Witness A");
    await site.keyboard.press("Control+Enter");
    assert.equal(await overlayText("Witness A"), true);
    assert.equal(await rich.innerText(), example);
    await overlayButton("Apply changes");
    await closed();
    assert.match(await rich.innerText(), /Witness A/);
    assert.deepEqual(await sent(), []);
    const clean = "Summarize the public filing.";
    await rich.fill(clean);
    assert.equal(await overlayButton("Undo changes", false), false);
    await rich.press("Enter");
    await site.waitForFunction(() => window.sent.length > 0);
    assert.deepEqual(await sent(), [clean]);

    await rich.fill(example);
    await send.click();
    await site.locator(panel).waitFor();
    await overlayButton("More options");
    await overlayButton("Send original once");
    await closed();
    await site.waitForFunction(() => window.sent.length > 1);
    await send.click();
    await site.locator(panel).waitFor();
    await site.keyboard.press("Escape");
    await closed();

    const settlement = "Witness Jordan Rivera can be reached at (212) 555-0198. Draft a reminder about the March 15 filing date and the $250,000 settlement amount.";
    await rich.fill(settlement);
    await send.click();
    await site.locator(panel).waitFor();
    assert.ok(await overlayText("In both drafts"));
    assert.ok(await overlayText("March 15"));
    assert.ok(await overlayText("<amount1>"));
    assert.ok(await overlayText("Changed or missing"));
    assert.ok(await overlayText("$250,000"));
    await site.keyboard.press("Control+Enter");
    assert.ok(await site.locator(panel).isVisible());
    assert.equal(await rich.innerText(), settlement);
    await shot(site, claude ? "claude-settlement" : "chatgpt-settlement");
    await site.keyboard.press("Escape");
    await closed();
    await rich.fill(narrative + " Advise counsel on the seven-day deadline.");
    await send.click();
    await site.locator(panel).waitFor();
    assert.equal(await overlayText("4 named locations"), true);
    await shot(site, claude ? "claude-risk" : "chatgpt-risk");
    await overlayButton("Generalize details");
    const timeout = Date.now() + 4000;
    while (!(await overlayButton("Apply changes", false)) && Date.now() < timeout) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(await overlayText("Changed or missing"), true);
    await site.keyboard.press("Meta+Enter");
    assert.ok(await site.locator(panel).isVisible());
    await shot(site, claude ? "claude-missing" : "chatgpt-missing");
    await overlayButton("I reviewed the changed or missing details", true, "checkbox");
    await overlayButton("Apply changes");
    await closed();
    assert.equal(await rich.innerText(), rewrite);
    await overlayButton("Undo changes");
    assert.match(await rich.innerText(), /seven-day deadline/);
    await options.uncheck("#show-lens");
    await site.locator(lens + "[data-hide-lens]").waitFor({ state: "attached" });
    await rich.fill(secret);
    await send.click();
    await site.locator(panel).waitFor();
    assert.equal(await overlayButton("More options", false), false);
    await site.keyboard.press("Escape");
    await closed();
    assert.deepEqual(await sent(), [clean, example]);
    await options.check("#show-lens");
    await site.locator(lens + ":not([data-hide-lens])").waitFor();

    await rich.fill(example);
    await send.click();
    await site.locator(panel).waitFor();
    await site.evaluate(() => history.pushState({}, "", "/chat/another-conversation"));
    await closed();
    await send.click();
    await site.locator(panel).waitFor();
    await rich.evaluate(el => el.remove());
    await closed();
    assert.deepEqual(await sent(), [clean, example]);
  });
}

test("workspace reviews missing facts, compares by keyboard and invalidates saved edits", async () => {
  await lab.setViewportSize({ width: 1280, height: 900 });
  await lab.bringToFront();
  await lab.click("[data-sample=cities]");
  await waitText(lab, "#risk", "4 named locations");
  await lab.click("#generalize");
  await waitText(lab, ".facts", "Changed or missing");
  assert.ok(await lab.isDisabled("#apply"));
  assert.ok(await lab.isDisabled("#copy"));
  await lab.check(".facts input");
  assert.ok(await lab.isEnabled("#apply"));
  await lab.focus(".compare");
  await lab.keyboard.down("Space");
  assert.match(await lab.innerText("#revision"), /Warsaw/);
  await lab.keyboard.up("Space");
  assert.equal(await lab.innerText("#revision"), rewrite);
  await lab.locator(".replacement").first().click();
  await lab.fill(".edit-box textarea", "Investigation sample");
  await lab.click(".save-part");
  assert.ok(await lab.isDisabled("#apply"));
  assert.equal(await lab.isChecked(".facts input"), false);
  await lab.check(".facts input");
  await lab.click("#apply");
  assert.match(await lab.inputValue("#content"), /Investigation sample/);
  await lab.click("#undo");
  assert.match(await lab.inputValue("#content"), /seven-day deadline/);
  const stored = await worker.evaluate(() => chrome.storage.local.get(null));
  assert.doesNotMatch(JSON.stringify(stored), /Investigation sample|Jordan|Witness A|Warsaw|seven-day deadline/);
});

test("offline demo guide opens both title cards and returns to the script", async () => {
  const guide = await page(new URL("../../../docs/demo.html", import.meta.url).href);
  assert.equal(await guide.locator("blockquote").count(), 3);
  await guide.click("#opening");
  assert.ok(await guide.locator("dialog").isVisible());
  assert.equal(await guide.locator("dialog p").isVisible(), false);
  await guide.keyboard.press("Escape");
  await guide.click("#closing");
  await waitText(guide, "dialog p", "Privacy, in focus.");
  await shot(guide, "closing");
  await guide.keyboard.press("Escape");
  await shot(guide, "guide");
  await guide.close();
});
