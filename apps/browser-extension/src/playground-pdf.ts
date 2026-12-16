import type { PDFDocumentProxy } from "pdfjs-dist";
import { createAnonymizedPdf, loadReviewPdf, renderPdfPage } from "./pdf-anonymizer";
import { buildAdditionalEntityExcerpt, buildPdfEntityExcerpt } from "./pdf-entity-scan";
import { collectPdfBrandEvidence, findIndirectPdfIdentifiers, isPdfBrandName } from "./pdf-indirect-identifiers";
import { brandRules, companyPlaceholder, companyWordsIn, groupBrands, groupCompanies, planPdfSubstitutions, type CompanyGroup, type PdfEdit, type ReplacementRule } from "./pdf-substitution";
import type { Message, Response } from "./messages";
import {
  findProtectedRows, findTerm, intersects, normalized, suggestTerms, type Box, type RedactionTerm, type ReviewPage, type Selection,
} from "./pdf-review";

export const bindPlaygroundPdf = (): void => {
  const card = document.querySelector<HTMLElement>("#pdf-workspace");
  if (!card) return;
  const get = <T extends HTMLElement>(id: string): T => card.querySelector<T>(`#${id}`)!;
  const input = get<HTMLInputElement>("pdf-file");
  const prompt = get<HTMLInputElement>("pdf-task");
  const review = get<HTMLElement>("pdf-review");
  const status = get<HTMLElement>("pdf-status");
  const stage = get<HTMLElement>("pdf-stage");
  const canvas = get<HTMLCanvasElement>("pdf-canvas");
  const overlay = get<HTMLElement>("pdf-marks");
  const list = get<HTMLElement>("pdf-terms");
  const modelStatus = get<HTMLElement>("pdf-model-status");
  const retryModel = get<HTMLButtonElement>("pdf-model-retry");
  const manualList = get<HTMLElement>("pdf-regions");
  const term = get<HTMLInputElement>("pdf-term");
  const termCompany = get<HTMLSelectElement>("pdf-term-company");
  const add = get<HTMLButtonElement>("pdf-add");
  const previous = get<HTMLButtonElement>("pdf-prev");
  const next = get<HTMLButtonElement>("pdf-next");
  const pagePicker = get<HTMLSelectElement>("pdf-page");
  const mode = get<HTMLSelectElement>("pdf-mode");
  const count = get<HTMLElement>("pdf-figure-count");
  const matchDetails = get<HTMLDetailsElement>("pdf-match-details");
  const matchList = get<HTMLElement>("pdf-match-list");
  const conflict = get<HTMLElement>("pdf-conflict");
  const confirm = get<HTMLInputElement>("pdf-confirm");
  const download = get<HTMLButtonElement>("pdf-export");
  let pdf: PDFDocumentProxy | undefined;
  let closePdf: (() => Promise<void>) | undefined;
  let pages: ReviewPage[] = [];
  let terms: RedactionTerm[] = [];
  let companies: CompanyGroup[] = [];
  let brands: CompanyGroup[] = [];
  let lastPlan: { key: string; edits: PdfEdit[] } | undefined;
  let regions: (Selection & { kind: "redact" | "protect"; replacement?: string })[] = [];
  let found: ReturnType<typeof findProtectedRows> = [];
  let pageIndex = 0;
  let rendering = false;
  let exporting = false;
  let scanningNames = false;
  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  let drag: { id: number; x: number; y: number } | undefined;
  let draft: Box | undefined;
  const locations = new Map<string, Selection[]>();

  const progress = get<HTMLProgressElement>("pdf-progress");
  const summary = get<HTMLElement>("pdf-summary");
  const compare = get<HTMLButtonElement>("pdf-compare");
  const comparison = get<HTMLElement>("pdf-comparison");

  function showOriginal(active: boolean) {
    overlay.hidden = active;
    compare.setAttribute("aria-pressed", String(active));
    comparison.textContent = active ? "Showing original" : "Hold to compare";
  }
  const release = () => showOriginal(false);
  compare.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || compare.disabled) return;
    compare.setPointerCapture(event.pointerId);
    showOriginal(true);
  };
  compare.onpointerup = compare.onpointercancel = compare.onlostpointercapture = release;
  compare.oncontextmenu = event => event.preventDefault();
  compare.onkeydown = event => {
    if (event.key === "Escape") release();
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) showOriginal(true);
    }
  };
  compare.onkeyup = event => {
    if (event.key === " " || event.key === "Enter") release();
  };
  compare.onblur = release;
  document.addEventListener("visibilitychange", release);
  window.addEventListener("blur", release);

  function setStatus(message: string, complete = false) {
    status.textContent = message;
    status.toggleAttribute("data-complete", complete);
  }
  function resetReceipt() {
    if (status.hasAttribute("data-complete")) {
      setStatus(`${pages.length} page${pages.length === 1 ? "" : "s"} ready for review.`);
    }
  }
  const inputs = get<HTMLElement>("pdf-inputs");
  const settings = get<HTMLButtonElement>("pdf-settings");
  function showInputs(open: boolean) {
    inputs.hidden = !open;
    settings.setAttribute("aria-expanded", String(open));
    settings.textContent = open ? "Hide options" : "Change PDF or figures";
  }
  settings.onclick = () => showInputs(inputs.hidden);
  const viewport = get<HTMLElement>("pdf-viewport");
  const minus = get<HTMLButtonElement>("pdf-minus");
  const plus = get<HTMLButtonElement>("pdf-plus");
  const undo = get<HTMLButtonElement>("pdf-undo");
  const redo = get<HTMLButtonElement>("pdf-redo");
  const nextStep = get<HTMLElement>("pdf-next-step");
  const steps = Array.from(card.querySelectorAll(".steps li"));
  const step = (n: number) => steps.forEach((el, i) => {
    if (i === n) el.setAttribute("aria-current", "step");
    else el.removeAttribute("aria-current");
  });
  let zoom = 100;
  const setZoom = (percent: number) => {
    zoom = Math.max(50, Math.min(250, percent));
    minus.disabled = zoom === 50;
    plus.disabled = zoom === 250;
    get<HTMLElement>("pdf-zoom").textContent = `${zoom}%`;
    stage.style.width = `${zoom}%`;
  };
  minus.onclick = () => setZoom(zoom - 25);
  plus.onclick = () => setZoom(zoom + 25);
  get<HTMLButtonElement>("pdf-fit").onclick = () => setZoom(100);

  const past: (typeof regions)[] = [];
  const future: (typeof regions)[] = [];
  function changeRegions(nextRegions: typeof regions) {
    past.push(regions);
    future.length = 0;
    regions = nextRegions;
    renderRegions();
    changed();
  }
  function stepHistory(from: typeof past, to: typeof past) {
    const restored = from.pop();
    if (!restored) return;
    to.push(regions);
    regions = restored;
    renderRegions();
    changed();
  }
  undo.onclick = () => stepHistory(past, future);
  redo.onclick = () => stepHistory(future, past);

  const drop = get<HTMLElement>("pdf-drop");
  card.addEventListener("dragover", event => {
    event.preventDefault();
    drop.classList.add("hover");
  });
  card.addEventListener("dragleave", event => {
    if (!card.contains(event.relatedTarget as Node | null)) drop.classList.remove("hover");
  });
  card.addEventListener("drop", event => {
    event.preventDefault();
    drop.classList.remove("hover");
    if (input.disabled || !event.dataTransfer) return;
    const files = event.dataTransfer.files;
    if (files.length !== 1 || !files[0] || !/\.pdf$/i.test(files[0].name)) {
      setStatus("Drop one searchable PDF at a time.");
      return;
    }
    input.files = files;
    input.dispatchEvent(new Event("change"));
  });

  let target: Box | undefined;
  let cursor: { x: number; y: number } | undefined;
  let start: typeof cursor;
  let pendingTask = false;

  const replacementFor = ({ text, replacement }: RedactionTerm) =>
    replacement ?? (/@/.test(text) && !/^https?:/i.test(text) ? "<Email>" : "<Identifier>");

  const termLocations = (text: string): Selection[] => {
    const key = normalized(text);
    const existing = locations.get(key);
    if (existing) return existing;
    const result = pages.flatMap((page, index) => findTerm(page, text).map(box => ({ page: index, box })));
    locations.set(key, result);
    return result;
  };
  const rules = (): ReplacementRule[] => {
    const aliases = new Set([...companies, ...brands].flatMap(group => group.aliases.map(normalized)));
    return [
      ...companies.filter(company => company.enabled).flatMap(company => company.aliases.map(text => ({ text, replacement: company.replacement }))),
      ...brandRules(brands),
      ...terms.filter(item => item.enabled && !aliases.has(normalized(item.text))).map(item => ({ text: item.text, replacement: replacementFor(item) })),
    ];
  };
  const edits = (selected = rules()): PdfEdit[] => {
    const key = JSON.stringify(selected);
    if (lastPlan?.key !== key) lastPlan = { key, edits: planPdfSubstitutions(pages, selected) };
    return [...lastPlan.edits, ...regions.filter(region => region.kind === "redact").map(region => ({
      page: region.page, box: region.box, replacement: region.replacement ?? "<Identifier>",
    }))];
  };
  const locks = (substitutions = edits()): Selection[] => {
    const companyWords = companyWordsIn(substitutions);
    return [
      ...found.flatMap(row => row.boxes.flatMap((box, index) => {
        const word = row.words[index]!;
        return companyWords.has(word) && !/[\d$€£¥%]/u.test(word.text) ? [] : [{ page: row.page, box }];
      })),
      ...regions.filter(region => region.kind === "protect"),
    ];
  };

  const renderMarks = (): void => {
    const page = pages[pageIndex];
    if (!page) return;
    const mark = (box: Box, kind: string, replacement = ""): HTMLElement => {
      const element = document.createElement("span");
      element.className = `pdf-box ${kind}`;
      element.style.left = `${(box.left / page.width) * 100}%`;
      element.style.top = `${(box.top / page.height) * 100}%`;
      element.style.width = `${((box.right - box.left) / page.width) * 100}%`;
      element.style.height = `${((box.bottom - box.top) / page.height) * 100}%`;
      if (replacement) {
        // Scale labels with the page while respecting short replacement boxes.
        const height = (box.bottom - box.top) * 0.73;
        const width = (box.right - box.left) / (replacement.length * 0.62);
        element.style.setProperty("--label-size", `${100 * Math.min(height, width) / page.width}cqw`);
        element.textContent = replacement;
        element.title = replacement;
      }
      return element;
    };
    overlay.replaceChildren(
      ...locks().filter(item => item.page === pageIndex).map(item => mark(item.box, "is-protected")),
      ...edits().filter(item => item.page === pageIndex).map(item => mark(item.box, "is-substituted", item.replacement)),
      ...(target ? [mark(target, "pdf-target")] : []),
      ...(draft ? [mark(draft, mode.value === "protect" ? "is-protected" : "is-redacted")] : []),
    );
  };

  const update = (): void => {
    const substitutions = edits();
    const protectedRegions = locks(substitutions);
    const pageCount = new Set(substitutions.map(edit => edit.page)).size;
    // A wrapped name has one replacement and may span multiple masking boxes.
    const total = substitutions.filter(edit => edit.replacement).length;
    const scope = pageCount === pages.length && pageCount > 1 ? "all " : "";
    const where = pageCount === 1 ? "on 1 page" : `across ${scope}${pageCount} pages`;
    summary.textContent = total
      ? `${total} change${total === 1 ? "" : "s"} ${where}`
      : "No changes selected";
    compare.disabled = rendering || exporting || !canvas.width
      || ![...substitutions, ...protectedRegions].some(item => item.page === pageIndex);
    if (compare.disabled) release();
    const protectedByPage = new Map<number, Box[]>();
    for (const lock of protectedRegions) {
      const boxes = protectedByPage.get(lock.page) ?? [];
      boxes.push(lock.box);
      protectedByPage.set(lock.page, boxes);
    }
    const blocked = substitutions.find(edit => protectedByPage.get(edit.page)?.some(box => intersects(edit.box, box)));
    conflict.textContent = blocked ? `A substitution overlaps protected content on page ${blocked.page + 1}.` : "";
    const hitPages = new Set(found.map(row => row.page)).size;
    count.textContent = found.length
      ? `${found.length} protected match${found.length === 1 ? "" : "es"} on ${hitPages} page${hitPages === 1 ? "" : "s"}`
      : prompt.value.trim() ? "No figures matched. Try quoting a row label or draw a protected area." : "Enter a task or draw a protected area.";
    const firstMatch = get<HTMLButtonElement>("pdf-show-figures");
    firstMatch.disabled = rendering || exporting || !found.length;
    const reason = exporting ? status.textContent || "Verifying output…" : rendering ? "Rendering the page…"
      : !canvas.width ? "Choose a PDF that can be previewed."
      : pendingTask ? "Checking figures…" : scanningNames ? "Waiting for the local model scan…"
      : blocked ? "Remove the overlap or change the protected area."
      : !substitutions.length ? "Select a substitution or draw a region."
      : prompt.value.trim() && !protectedRegions.length ? "Protect a matching figure or clear the figures field."
      : !confirm.checked ? "Confirm your review to enable export." : "";
    download.disabled = Boolean(reason);
    nextStep.textContent = reason;
    confirm.disabled = exporting || scanningNames || pendingTask || rendering;
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    step(download.disabled && !exporting ? 1 : 2);
    renderMarks();
  };

  const showPage = async (index: number): Promise<void> => {
    if (rendering || exporting || !pdf || !pages[index]) return;
    target = draft = cursor = start = drag = undefined;
    viewport.scrollTop = viewport.scrollLeft = 0;
    const document = pdf;
    release();
    pageIndex = index;
    pagePicker.value = String(index);
    rendering = true;
    const restorePicker = !input.disabled;
    input.disabled = true;
    previous.disabled = next.disabled = pagePicker.disabled = true;
    update();
    try {
      const page = await document.getPage(index + 1);
      await renderPdfPage(page, canvas, Math.min(3, 2100 / pages[index]!.width, Math.sqrt(7_800_000 / (pages[index]!.width * pages[index]!.height))));
    } catch {
      setStatus("This page could not be previewed. Choose another PDF.");
      confirm.checked = false;
      canvas.width = canvas.height = 0;
    } finally {
      rendering = false;
      if (restorePicker) input.disabled = false;
      pagePicker.disabled = false;
      previous.disabled = index === 0;
      next.disabled = index === pages.length - 1;
      update();
    }
  };

  async function jump(page: number, box?: Box) {
    if (rendering || exporting) return;
    if (pageIndex !== page) await showPage(page);
    if (pageIndex !== page || !canvas.width) return;
    target = box;
    renderMarks();
    overlay.querySelector(".pdf-target")?.scrollIntoView({ block: "center", inline: "center" });
  }

  const changed = (): void => {
    resetReceipt();
    confirm.checked = false;
    update();
  };

  const renderTerms = (): void => {
    const byCategory = new Map<string, HTMLElement[]>();
    function suggestion(category: string, item: CompanyGroup | RedactionTerm) {
      const isGroup = "aliases" in item;
      const texts = isGroup ? item.aliases : [item.text];
      const row = document.createElement("div");
      row.className = "between";
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = item.enabled;
      checkbox.onchange = () => { item.enabled = checkbox.checked; changed(); };
      const body = document.createElement("span");
      body.textContent = isGroup ? item.replacement : item.text;
      const detail = document.createElement("small");
      detail.textContent = isGroup ? texts.join(" · ") : `→ ${replacementFor(item)}`;
      body.append(detail);
      label.append(checkbox, body);
      const locate = document.createElement("button");
      locate.className = "compact";
      locate.textContent = "Find";
      locate.setAttribute("aria-label", `Find ${body.textContent}`);
      let index = 0;
      locate.onclick = () => {
        const hits = texts.flatMap(termLocations);
        if (!hits.length) {
          setStatus("No exact match. Mark the area on the page instead.");
          return;
        }
        const hit = hits[index % hits.length]!;
        void jump(hit.page, hit.box);
        locate.textContent = `${index % hits.length + 1} / ${hits.length}`;
        index++;
      };
      row.append(label, locate);
      const entries = byCategory.get(category) ?? [];
      entries.push(row);
      byCategory.set(category, entries);
    }
    const groups = [...companies, ...brands];
    const grouped = new Set(groups.flatMap(group => group.aliases.map(normalized)));
    for (const company of companies) suggestion("Companies", company);
    for (const brand of brands) suggestion("Brands", brand);
    for (const item of terms) {
      if (grouped.has(normalized(item.text))) continue;
      const group = item.replacement === "<Event date>" ? "Dates"
        : item.replacement === "<Address>" || item.replacement === "<Location>" ? "Addresses and locations" : "Other identifiers";
      suggestion(group, item);
    }
    list.replaceChildren(...Array.from(byCategory, ([category, rows]) => {
      const section = document.createElement("details");
      section.open = true;
      const heading = document.createElement("summary");
      heading.textContent = `${category} (${rows.length})`;
      section.append(heading, ...rows);
      return section;
    }));
    if (!byCategory.size) list.textContent = "No suggestions yet. Add text or mark a region.";
    const selected = termCompany.value;
    termCompany.replaceChildren(
      new Option("New company", "new"),
      ...companies.map((company, index) => new Option(company.replacement, String(index))),
      new Option("Other identifier", "identifier"),
    );
    if (Array.from(termCompany.options).some(option => option.value === selected)) termCompany.value = selected;
    const regionMode = mode.value;
    mode.replaceChildren(
      new Option("Substitute identifier", "redact"),
      ...groups.map(group => new Option(`Substitute with ${group.replacement}`, group.replacement)),
      new Option("Protect region", "protect"),
    );
    if (Array.from(mode.options).some(option => option.value === regionMode)) mode.value = regionMode;
  };

  const renderRegions = (): void => {
    manualList.replaceChildren(...regions.map((region, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `Remove ${region.kind === "protect" ? "protection" : region.replacement ?? "substitution"} on p. ${region.page + 1}`;
      button.addEventListener("click", () => {
        changeRegions(regions.filter((_, i) => i !== index));
      });
      return button;
    }));
  };

  const scanPrompt = (): void => {
    pendingTask = false;
    found = findProtectedRows(pages, prompt.value);
    matchDetails.hidden = !found.length;
    matchList.replaceChildren(...found.map(row => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `P. ${row.page + 1} · ${row.text}`;
      button.addEventListener("click", () => void jump(row.page, row.boxes[0]));
      return button;
    }));
    update();
  };

  const scanNames = async (document: PDFDocumentProxy): Promise<void> => {
    const excerpt = buildPdfEntityExcerpt(pages);
    if (!excerpt || scanningNames) return;
    resetReceipt();
    scanningNames = true;
    confirm.checked = false;
    retryModel.hidden = true;
    modelStatus.textContent = "Grouping company names and aliases with the local model…";
    update();
    try {
      const scan = async (sample: string, brands = false): Promise<string[][]> => {
        const result: Response = await chrome.runtime.sendMessage({ type: "FIND_PDF_ENTITY_NAMES", excerpt: sample, brands } satisfies Message);
        if (!result.ok || !("groups" in result)) throw new Error("Model scan failed.");
        return result.groups;
      };
      const primary = await scan(excerpt);
      if (document !== pdf) return;
      const additional = buildAdditionalEntityExcerpt(pages, excerpt);
      let extra: string[][] = [];
      let partial = false;
      if (pages.length > 5 && additional) {
        modelStatus.textContent = "Checking additional filing sections for companies…";
        try { extra = await scan(additional); } catch { partial = true; }
      }
      if (document !== pdf) return;
      const modelGroups = [...primary, ...extra].map(group => group.filter(name => termLocations(name).length > 0));
      companies = groupCompanies([...companies.map(company => company.aliases), ...modelGroups.filter(group => group.length)], pages[0]);
      const companiesAliases = companies.flatMap(company => company.aliases);
      const companyKeys = new Set(companiesAliases.map(normalized));
      const { marked, issuerAliases, legalRoots, excerpt: brandExcerpt } = collectPdfBrandEvidence(pages, companiesAliases);
      let modelBrands: string[][] = [];
      if (brandExcerpt) {
        modelStatus.textContent = "Checking brand and product names with the local model…";
        try {
          modelBrands = (await scan(brandExcerpt, true)).map(group => group.map(name => name.split(/[®™]/u)[0]!.replace(/\s+TM$/u, "").trim()));
        } catch { partial = true; }
      }
      if (document !== pdf) return;
      const trademarkKeys = new Set(marked.map(normalized));
      const modelNames = modelBrands.flat().filter(name => isPdfBrandName(name, trademarkKeys.has(normalized(name))));
      const recognizedBrandKeys = new Set([...modelNames, ...marked].map(normalized));
      const confirmedIssuerAliases = issuerAliases.filter(group => group.some(name => recognizedBrandKeys.has(normalized(name)))
        || legalRoots.has(normalized(group[1]!)));
      const recognized = [...confirmedIssuerAliases, ...[...modelNames, ...marked].map(name => [name])].map(group => group.filter(name =>
        !companyKeys.has(normalized(name)) && termLocations(name).length > 0));
      brands = groupBrands(recognized.filter(group => group.length));
      modelStatus.textContent = partial ? "Part of the local scan failed. Check names and brands manually."
        : companies.length || brands.length ? "The local model checked excerpts. Review matches on every page."
        : "No companies found in the sampled text. Check names and logos manually.";
      retryModel.hidden = !partial;
      confirm.checked = false;
      renderTerms();
    } catch {
      if (document !== pdf) return;
      modelStatus.textContent = "The local model scan couldn’t finish. You can review the pattern suggestions or add exact names.";
      retryModel.hidden = false;
    } finally {
      if (document === pdf) {
        scanningNames = false;
        update();
      }
    }
  };

  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file || rendering || exporting) return;
    input.disabled = true;
    review.hidden = settings.hidden = true;
    showInputs(true);
    step(0);
    clearTimeout(scanTimer);
    pendingTask = false;
    prompt.disabled = true;
    term.value = "";
    setZoom(100);
    pageIndex = 0;
    past.length = future.length = 0;
    retryModel.hidden = true;
    modelStatus.textContent = "";
    release();
    setStatus("Opening PDF on this device…");
    progress.hidden = false;
    progress.removeAttribute("value");
    try {
      pdf = undefined;
      scanningNames = false;
      await closePdf?.();
      closePdf = undefined;
      const loaded = await loadReviewPdf(file, (page, total) => {
        progress.max = total;
        progress.value = page - 1;
        setStatus(`Reading page ${page} of ${total}…`);
      });
      progress.hidden = true;
      pdf = loaded.pdf;
      closePdf = loaded.close;
      pages = loaded.pages;
      locations.clear();
      companies = [];
      brands = groupBrands(collectPdfBrandEvidence(pages, []).marked.map(name => [name]));
      lastPlan = undefined;
      terms = [...findIndirectPdfIdentifiers(pages), ...suggestTerms(pages)].filter((item, index, list) =>
        list.findIndex(other => normalized(other.text) === normalized(item.text)) === index);
      regions = [];
      found = [];
      pagePicker.replaceChildren(...pages.map((_, index) => new Option(`Page ${index + 1} of ${pages.length}`, String(index))));
      renderTerms();
      renderRegions();
      review.hidden = settings.hidden = false;
      showInputs(false);
      confirm.checked = false;
      scanPrompt();
      status.textContent = `${pages.length} page${pages.length === 1 ? "" : "s"} ready for review.`;
      await showPage(0);
      void scanNames(loaded.pdf);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Couldn’t open this PDF.";
    } finally {
      progress.hidden = true;
      input.disabled = false;
      input.value = "";
      prompt.disabled = false;
    }
  });

  prompt.addEventListener("input", () => {
    confirm.checked = false;
    if (!pdf) return;
    resetReceipt();
    pendingTask = true;
    update();
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanPrompt, 180);
  });
  get<HTMLButtonElement>("pdf-show-figures").addEventListener("click", () => {
    if (found[0]) void jump(found[0].page, found[0].boxes[0]);
  });
  previous.addEventListener("click", () => void showPage(pageIndex - 1));
  next.addEventListener("click", () => void showPage(pageIndex + 1));
  pagePicker.addEventListener("change", () => void showPage(Number(pagePicker.value)));
  confirm.addEventListener("change", update);
  retryModel.addEventListener("click", () => { if (pdf) void scanNames(pdf); });
  const addTerm = (): void => {
    const value = term.value.trim();
    if (!value) return;
    const matches = termLocations(value);
    if (!matches.length) {
      setStatus("Text not found. Draw a region to redact an image or logo.");
      return;
    }
    if (termCompany.value === "identifier") {
      const existing = terms.find(item => normalized(item.text) === normalized(value));
      if (existing) existing.enabled = true;
      else terms.unshift({ text: value, enabled: true });
    } else {
      const current = companies.find(company => company.aliases.some(alias => normalized(alias) === normalized(value)));
      const target = termCompany.value === "new" ? current : companies[Number(termCompany.value)];
      if (current && target !== current) {
        current.aliases = current.aliases.filter(alias => normalized(alias) !== normalized(value));
      }
      if (target) {
        if (!target.aliases.some(alias => normalized(alias) === normalized(value))) target.aliases.push(value);
        target.enabled = true;
      } else {
        let index = companies.length;
        while (companies.some(company => company.replacement === companyPlaceholder(index))) index++;
        companies.push({ aliases: [value], replacement: companyPlaceholder(index), enabled: true });
      }
      companies = companies.filter(company => company.aliases.length);
    }
    term.value = "";
    setStatus(`Selected matches on ${new Set(matches.map(match => match.page)).size} pages.`);
    renderTerms();
    changed();
    void jump(matches[0]!.page, matches[0]!.box);
  };
  add.addEventListener("click", addTerm);
  term.addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); addTerm(); }
  });

  const position = (event: PointerEvent): { x: number; y: number } => {
    const bounds = stage.getBoundingClientRect();
    const page = pages[pageIndex]!;
    return {
      x: Math.max(0, Math.min(page.width, ((event.clientX - bounds.left) / bounds.width) * page.width)),
      y: Math.max(0, Math.min(page.height, ((event.clientY - bounds.top) / bounds.height) * page.height)),
    };
  };
  stage.addEventListener("pointerdown", event => {
    if (event.button !== 0 || rendering || exporting || !canvas.width) return;
    target = draft = cursor = start = undefined;
    stage.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, ...position(event) };
  });
  stage.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const { x, y } = position(event);
    draft = { left: Math.min(drag.x, x), top: Math.min(drag.y, y), right: Math.max(drag.x, x), bottom: Math.max(drag.y, y) };
    renderMarks();
  });
  const addRegion = (box: Box) => {
    const replacement = [...companies, ...brands].find(group => group.replacement === mode.value)?.replacement;
    changeRegions([...regions, {
      page: pageIndex,
      box,
      kind: mode.value === "protect" ? "protect" : "redact",
      ...(replacement ? { replacement } : {}),
    }]);
  };
  stage.addEventListener("pointerup", event => {
    if (drag?.id === event.pointerId && draft && draft.right - draft.left >= 3 && draft.bottom - draft.top >= 3) addRegion(draft);
  });
  stage.addEventListener("keydown", event => {
    if (drag || rendering || exporting || !canvas.width) return;
    const page = pages[pageIndex]!;
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    cursor ??= { x: page.width / 2, y: page.height / 2 };
    const stepSize = event.shiftKey ? 1 : 8;
    if (event.key === "Escape") {
      cursor = start = draft = target = undefined;
      renderMarks();
      return;
    }
    if (event.key === "Enter") {
      if (!start) start = { ...cursor };
      else if (draft && draft.right - draft.left >= 3 && draft.bottom - draft.top >= 3) {
        addRegion(draft);
        draft = start = undefined;
      }
    }
    if (event.key === "ArrowLeft") cursor.x = Math.max(0, cursor.x - stepSize);
    if (event.key === "ArrowRight") cursor.x = Math.min(page.width, cursor.x + stepSize);
    if (event.key === "ArrowUp") cursor.y = Math.max(0, cursor.y - stepSize);
    if (event.key === "ArrowDown") cursor.y = Math.min(page.height, cursor.y + stepSize);
    const { x, y } = cursor;
    target = { left: x, right: x, top: y, bottom: y };
    if (start) draft = { left: Math.min(x, start.x), right: Math.max(x, start.x), top: Math.min(y, start.y), bottom: Math.max(y, start.y) };
    renderMarks();
    overlay.querySelector(".pdf-target")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  stage.addEventListener("lostpointercapture", () => {
    drag = undefined;
    draft = undefined;
    renderMarks();
  });

  download.addEventListener("click", async () => {
    if (!pdf || exporting || overlay.hidden) return;
    scanPrompt();
    if (download.disabled) return;
    exporting = true;
    release();
    setStatus("Preparing export…");
    input.disabled = settings.disabled = true;
    review.inert = true;
    prompt.disabled = true;
    update();
    try {
      const protectedRegions = locks();
      const selected = rules();
      const bytes = await createAnonymizedPdf(
        pdf, pages, edits(selected), protectedRegions, selected,
        (message) => { nextStep.textContent = status.textContent = message; },
      );
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "anonymized-report.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setStatus(protectedRegions.length ? "Protected text passed verification." : "The anonymized copy passed verification.", true);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Couldn’t verify the redacted PDF.";
    } finally {
      exporting = false;
      input.disabled = settings.disabled = false;
      prompt.disabled = false;
      review.inert = false;
      update();
      nextStep.textContent = status.hasAttribute("data-complete")
        ? `Export verified · ${pages.length} page${pages.length === 1 ? "" : "s"} · anonymized-report.pdf`
        : status.textContent;
    }
  });
};
