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
      ...terms.filter(item => item.enabled && !aliases.has(normalized(item.text))).map(({ text, replacement }) => ({
        text, replacement: replacement ?? (/@/.test(text) && !/^https?:/i.test(text) ? "<Email>" : "<Identifier>"),
      })),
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
        element.textContent = replacement;
        element.title = replacement;
      }
      return element;
    };
    overlay.replaceChildren(
      ...locks().filter(item => item.page === pageIndex).map(item => mark(item.box, "is-protected")),
      ...edits().filter(item => item.page === pageIndex).map(item => mark(item.box, "is-substituted", item.replacement)),
      ...(draft ? [mark(draft, mode.value === "protect" ? "is-protected" : "is-redacted")] : []),
    );
  };

  const update = (): void => {
    const substitutions = edits();
    const protectedRegions = locks(substitutions);
    const protectedByPage = new Map<number, Box[]>();
    for (const lock of protectedRegions) {
      const boxes = protectedByPage.get(lock.page) ?? [];
      boxes.push(lock.box);
      protectedByPage.set(lock.page, boxes);
    }
    const blocked = substitutions.find(edit => protectedByPage.get(edit.page)?.some(box => intersects(edit.box, box)));
    conflict.textContent = blocked ? `A substitution overlaps protected content on page ${blocked.page + 1}.` : "";
    count.textContent = found.length
      ? `${found.length} protected rows and headings · ${new Set(found.map(row => row.page)).size} pages`
      : prompt.value.trim() ? "No figures matched. Try quoting a row label or draw a protected area." : "Enter a task or draw a protected area.";
    const firstMatch = get<HTMLButtonElement>("pdf-show-figures");
    firstMatch.disabled = rendering || exporting || !found.length;
    download.disabled = exporting || rendering || scanningNames || !confirm.checked || !substitutions.length || !!blocked
      || (prompt.value.trim() !== "" && !protectedRegions.length);
    renderMarks();
  };

  const showPage = async (index: number): Promise<void> => {
    if (rendering || exporting || !pdf) return;
    const document = pdf;
    pageIndex = index;
    pagePicker.value = String(index);
    rendering = true;
    const restorePicker = !input.disabled;
    input.disabled = true;
    previous.disabled = next.disabled = pagePicker.disabled = true;
    try {
      const page = await document.getPage(index + 1);
      await renderPdfPage(page, canvas, Math.min(1.5, 1050 / pages[index]!.width));
    } catch {
      status.textContent = "This page could not be previewed. Choose another PDF.";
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

  const changed = (): void => {
    confirm.checked = false;
    update();
  };

  const renderTerms = (): void => {
    const checkboxRow = (name: string, replacement: string, enabled: boolean, toggle: (checked: boolean) => void, aliases?: string[]): HTMLElement => {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = enabled;
      checkbox.addEventListener("change", () => {
        toggle(checkbox.checked);
        changed();
      });
      const text = document.createElement("span");
      text.textContent = name;
      if (aliases) {
        label.dataset.replacement = replacement;
        const detail = document.createElement("small");
        detail.className = "pdf-company-aliases";
        detail.textContent = aliases.join(" · ");
        text.append(detail);
      }
      label.append(checkbox, text);
      return label;
    };
    const groups = [...companies, ...brands];
    const grouped = new Set(groups.flatMap(group => group.aliases.map(normalized)));
    list.replaceChildren(
      ...groups.map(group => checkboxRow(group.replacement, group.replacement, group.enabled,
        checked => { group.enabled = checked; }, group.aliases)),
      ...terms.filter(item => !grouped.has(normalized(item.text))).map(item =>
        checkboxRow(item.replacement ? `${item.text} → ${item.replacement}` : item.text, item.replacement ?? "<Identifier>", item.enabled,
          checked => { item.enabled = checked; })),
    );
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
        regions.splice(index, 1);
        renderRegions();
        changed();
      });
      return button;
    }));
  };

  const scanPrompt = (): void => {
    found = findProtectedRows(pages, prompt.value);
    matchDetails.hidden = !found.length;
    matchList.replaceChildren(...found.map(row => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `P. ${row.page + 1} · ${row.text}`;
      button.addEventListener("click", () => void showPage(row.page));
      return button;
    }));
    update();
  };

  const scanNames = async (document: PDFDocumentProxy): Promise<void> => {
    const excerpt = buildPdfEntityExcerpt(pages);
    if (!excerpt || scanningNames) return;
    scanningNames = true;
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
      modelStatus.textContent = companies.length
        ? `Local model grouped ${companies.length} companies and ${brands.length} brands. ${partial ? "One scan did not finish." : "Review the proposed substitutions."}`
        : "The local model found no company names in the sampled text.";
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
    review.hidden = true;
    retryModel.hidden = true;
    modelStatus.textContent = "";
    status.textContent = "Opening PDF locally…";
    try {
      pdf = undefined;
      scanningNames = false;
      await closePdf?.();
      closePdf = undefined;
      const loaded = await loadReviewPdf(file, (page, total) => { status.textContent = `Reading page ${page} of ${total}…`; });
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
      review.hidden = false;
      confirm.checked = false;
      scanPrompt();
      status.textContent = `${pages.length} pages ready for review.`;
      await showPage(0);
      void scanNames(loaded.pdf);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Couldn’t open this PDF.";
    } finally {
      input.disabled = false;
      input.value = "";
    }
  });

  prompt.addEventListener("input", () => {
    confirm.checked = false;
    download.disabled = true;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanPrompt, 180);
  });
  get<HTMLButtonElement>("pdf-show-figures").addEventListener("click", () => {
    if (found[0]) void showPage(found[0].page);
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
      status.textContent = "Text not found. Draw a region to redact an image or logo.";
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
    status.textContent = `Selected matches on ${new Set(matches.map(match => match.page)).size} pages.`;
    renderTerms();
    changed();
    void showPage(matches[0]!.page);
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
    stage.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, ...position(event) };
  });
  stage.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const { x, y } = position(event);
    draft = { left: Math.min(drag.x, x), top: Math.min(drag.y, y), right: Math.max(drag.x, x), bottom: Math.max(drag.y, y) };
    renderMarks();
  });
  stage.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId || !draft || draft.right - draft.left < 3 || draft.bottom - draft.top < 3) return;
    const replacement = [...companies, ...brands].find(group => group.replacement === mode.value)?.replacement;
    regions.push({
      page: pageIndex,
      box: draft,
      kind: mode.value === "protect" ? "protect" : "redact",
      ...(replacement ? { replacement } : {}),
    });
    renderRegions();
    changed();
  });
  stage.addEventListener("lostpointercapture", () => {
    drag = undefined;
    draft = undefined;
    renderMarks();
  });

  download.addEventListener("click", async () => {
    if (!pdf || exporting) return;
    scanPrompt();
    if (download.disabled) return;
    exporting = true;
    input.disabled = true;
    review.inert = true;
    prompt.disabled = true;
    update();
    try {
      const protectedRegions = locks();
      const selected = rules();
      const bytes = await createAnonymizedPdf(
        pdf, pages, edits(selected), protectedRegions, selected,
        (message) => { status.textContent = message; },
      );
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "anonymized-report.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      status.textContent = protectedRegions.length ? "Downloaded. Protected text passed verification." : "Downloaded the verified anonymized PDF.";
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Couldn’t verify the redacted PDF.";
    } finally {
      exporting = false;
      input.disabled = false;
      prompt.disabled = false;
      review.inert = false;
      update();
    }
  });
};
