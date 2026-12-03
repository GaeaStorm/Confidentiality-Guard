import {
  AnnotationMode, getDocument, GlobalWorkerOptions, OPS, TextLayer, type PDFDocumentProxy, type PDFPageProxy,
} from "pdfjs-dist";
import {
  beginText, endText, PDFDocument, PDFName, popGraphicsState, pushGraphicsState, setFontAndSize,
  setFillingRgbColor, setTextMatrix, setTextRenderingMode, showText, StandardFonts, TextRenderingMode,
} from "pdf-lib";
import { findTermOccurrences, intersects, rowText, type Box, type ReviewPage, type Selection, type Word } from "./pdf-review";
import { matchesReplacement, type PdfEdit, type ReplacementRule } from "./pdf-substitution";

const MAX_BYTES = 20_000_000;
const MAX_PAGES = 300;
const MAX_PIXELS = 8_000_000;

const openPdf = (data: Uint8Array) => {
  GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("pdf.worker.min.mjs");
  return getDocument({
    data,
    cMapUrl: chrome.runtime.getURL("pdf-cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: chrome.runtime.getURL("pdf-fonts/"),
    useWasm: false,
    enableXfa: false,
    stopAtErrors: true,
  });
};

const pageWords = async (pdfPage: PDFPageProxy): Promise<ReviewPage> => {
  const viewport = pdfPage.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const container = document.createElement("div");
  container.className = "pdf-measure";
  container.style.setProperty("--total-scale-factor", String(pdfPage.userUnit));
  document.body.append(container);
  try {
    const content = await pdfPage.getTextContent({ disableNormalization: true });
    const layer = new TextLayer({ container, textContentSource: content, viewport });
    container.style.width = `${width}px`;
    container.style.height = `${height}px`;
    await layer.render();
    const bounds = container.getBoundingClientRect();
    const range = document.createRange();
    const words: Word[] = [];
    for (const span of layer.textDivs) {
      const node = span.firstChild;
      if (!(node instanceof Text)) continue;
      for (const match of node.data.matchAll(/\S+/gu)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rect = range.getBoundingClientRect();
        const box = {
          left: Math.max(0, rect.left - bounds.left),
          top: Math.max(0, rect.top - bounds.top),
          right: Math.min(width, rect.right - bounds.left),
          bottom: Math.min(height, rect.bottom - bounds.top),
        };
        if (box.right > box.left && box.bottom > box.top) words.push({ text: match[0], box });
      }
    }
    const center = (word: Word): number => (word.box.top + word.box.bottom) / 2;
    const rows: Word[][] = [];
    for (const word of words.sort((a, b) => center(a) - center(b))) {
      const last = rows.at(-1);
      const first = last?.[0];
      if (last && first && Math.abs(center(first) - center(word)) < Math.min(4, (word.box.bottom - word.box.top) / 2)) {
        last.push(word);
      } else {
        rows.push([word]);
      }
    }
    rows.forEach(row => row.sort((a, b) => a.box.left - b.box.left));
    return { width, height, rows, words: rows.flat() };
  } finally {
    container.remove();
  }
};

export const loadReviewPdf = async (
  file: File,
  progress: (page: number, total: number) => void,
): Promise<{ pdf: PDFDocumentProxy; pages: ReviewPage[]; close: () => Promise<void> }> => {
  if (file.size > MAX_BYTES) throw new Error("Choose a PDF under 20 MB.");
  const task = openPdf(new Uint8Array(await file.arrayBuffer()));
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error("Choose a PDF with 300 pages or fewer.");
    const pages: ReviewPage[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      progress(number, pdf.numPages);
      const page = await pdf.getPage(number);
      if (page.rotate !== 0) throw new Error(`Page ${number} is rotated. Save an upright copy before redacting.`);
      const review = await pageWords(page);
      if (!review.words.length) throw new Error(`Page ${number} has no searchable text. This workflow requires a text-bearing PDF on every page.`);
      pages.push(review);
      page.cleanup();
    }
    return { pdf, pages, close: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    throw error;
  }
};

export const renderPdfPage = async (page: PDFPageProxy, canvas: HTMLCanvasElement, scale: number): Promise<void> => {
  const viewport = page.getViewport({ scale });
  if (viewport.width * viewport.height > MAX_PIXELS) throw new Error("A PDF page exceeds the local rendering limit.");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE, background: "#fff" }).promise;
};

const pngBytes = async (canvas: HTMLCanvasElement): Promise<ArrayBuffer> => {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The browser could not encode the redacted page.");
  return blob.arrayBuffer();
};

const perPage = (regions: Selection[], count: number) => Array.from({ length: count }, (_, page) =>
  regions.filter(region => region.page === page).map(region => region.box));

const containsWordCenter = (box: Box, word: Word): boolean => {
  const x = (word.box.left + word.box.right) / 2;
  const y = (word.box.top + word.box.bottom) / 2;
  return box.left <= x && box.right >= x && box.top <= y && box.bottom >= y;
};

const backgroundNear = (context: CanvasRenderingContext2D, box: Box, scale: number): [number, number, number] => {
  // Sample the selected area rather than adjacent borders, which can be dark
  // even when the text is on a white background.
  const x = Math.floor(box.left * scale);
  const y = Math.floor(box.top * scale);
  const width = Math.ceil(box.right * scale) - x;
  const height = Math.ceil(box.bottom * scale) - y;
  const { data } = context.getImageData(x, y, width, height);
  const frequency = new Map<number, number>();
  let background = 0xffffff;
  let max = 0;
  for (let row = 0; row < height; row += Math.max(1, Math.floor(height / 20))) {
    for (let col = 0; col < width; col += Math.max(1, Math.floor(width / 30))) {
      const offset = (row * width + col) * 4;
      const color = data[offset]! << 16 | data[offset + 1]! << 8 | data[offset + 2]!;
      const count = (frequency.get(color) ?? 0) + 1;
      frequency.set(color, count);
      if (count > max) {
        max = count;
        background = color;
      }
    }
  }
  return [background >> 16, (background >> 8) & 255, background & 255];
};

/** Use free space around a short name without moving nearby words or financial cells. */
const labelSlot = (edit: PdfEdit, neighbors: Box[], pageWidth: number): Box => {
  const { box } = edit;
  let left = Math.max(0, box.left - 8);
  let right = Math.min(pageWidth, box.right + 17);
  const center = (box.top + box.bottom) / 2;
  for (const neighbor of neighbors) {
    if (center < neighbor.top || center > neighbor.bottom) continue;
    if (neighbor.right <= box.left + 1) left = Math.max(left, neighbor.right + 1);
    if (neighbor.left >= box.right - 1) right = Math.min(right, neighbor.left - 1);
  }
  return { ...box, left: Math.min(left, box.left), right: Math.max(right, box.right) };
};

export const createAnonymizedPdf = async (
  pdf: PDFDocumentProxy,
  pages: ReviewPage[],
  edits: PdfEdit[],
  locks: Selection[],
  identifiers: ReplacementRule[],
  progress: (message: string) => void,
): Promise<Uint8Array<ArrayBuffer>> => {
  const editsByPage = Array.from({ length: pages.length }, () => [] as PdfEdit[]);
  for (const edit of edits) editsByPage[edit.page]?.push(edit);
  const locksByPage = perPage(locks, pages.length);
  const output = await PDFDocument.create({ updateMetadata: false });
  const font = await output.embedFont(StandardFonts.Helvetica);
  const charset = new Set(font.getCharacterSet());
  const canvas = document.createElement("canvas");
  const scale = 2.5;
  try {
    for (const [index, source] of pages.entries()) {
      progress(`Substituting identifiers on page ${index + 1} of ${pages.length}…`);
      const locked = locksByPage[index] ?? [];
      const pageEdits = editsByPage[index] ?? [];
      if (pageEdits.some(edit => locked.some(box => intersects(edit.box, box)))) {
        throw new Error(`A substitution overlaps a protected region on page ${index + 1}. Review the selections before exporting.`);
      }
      const original = await pdf.getPage(index + 1);
      const operations = await original.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
      if (operations.fnArray.some((op, n) => op === OPS.setTextRenderingMode && [3, 7].includes(operations.argsArray[n]?.[0]))) {
        throw new Error(`Page ${index + 1} uses hidden text. Use a searchable PDF with visible text for this workflow.`);
      }
      await renderPdfPage(original, canvas, scale);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The browser could not open the page for redaction.");
      const backgrounds = pageEdits.map(edit => backgroundNear(context, edit.box, scale));
      const removed = new Set(pageEdits.flatMap(edit => edit.words ?? source.words.filter(word => containsWordCenter(edit.box, word))));
      const retained = source.words.filter(word => !removed.has(word));
      for (const [editIndex, { box }] of pageEdits.entries()) {
        context.fillStyle = `rgb(${backgrounds[editIndex]!.join(",")})`;
        const x = Math.floor(box.left * scale);
        const y = Math.floor(box.top * scale);
        context.fillRect(x, y, Math.ceil(box.right * scale) - x, Math.ceil(box.bottom * scale) - y);
      }
      const page = output.addPage([source.width, source.height]);
      const image = await output.embedPng(await pngBytes(canvas));
      page.drawImage(image, { x: 0, y: source.height - canvas.height / scale, width: canvas.width / scale, height: canvas.height / scale });
      const fontKey = page.node.newFontDictionary(font.name, font.ref);
      // Rebuild searchable words in reading order without copying source PDF objects.
      const neighboringWords = retained.map(word => word.box);
      const writeRetained = ({ text, box }: Word): void => {
        const safeText = Array.from(text).filter(char => charset.has(char.codePointAt(0)!)).join("");
        if (safeText !== text && locked.some(lock => containsWordCenter(lock, { text, box }))) {
          throw new Error(`A protected value on page ${index + 1} could not be preserved in the searchable layer.`);
        }
        if (!safeText) return;
        const size = Math.max(1, (box.bottom - box.top) * 0.85);
        const textWidth = font.widthOfTextAtSize(safeText, size);
        if (textWidth <= 0) return;
        page.pushOperators(
          pushGraphicsState(), beginText(), setFontAndSize(fontKey, size), setTextRenderingMode(TextRenderingMode.Invisible),
          setTextMatrix((box.right - box.left) / textWidth, 0, 0, 1, box.left, source.height - box.bottom + size * 0.22),
          showText(font.encodeText(`${safeText} `)), endText(), popGraphicsState(),
        );
      };
      const writeReplacement = (edit: PdfEdit, editIndex: number): void => {
        const text = Array.from(edit.replacement).filter(char => charset.has(char.codePointAt(0)!)).join("");
        const slot = labelSlot(edit, [...neighboringWords, ...pageEdits.filter(other => other !== edit).map(other => other.box), ...locked], source.width);
        const size = Math.min(12, Math.max(4.5, (edit.box.bottom - edit.box.top - 2) * 0.74));
        const natural = font.widthOfTextAtSize(text, size);
        const scaleX = Math.min(1, (slot.right - slot.left - 1) / natural);
        if (scaleX <= 0) throw new Error(`A substitution on page ${index + 1} is too small to render.`);
        const left = Math.max(slot.left + 0.5, Math.min(edit.box.left + 1.4, slot.right - natural * scaleX - 0.5));
        const [r, g, b] = backgrounds[editIndex]!;
        const ink = (r * 0.2126 + g * 0.7152 + b * 0.0722) < 135 ? 1 : 0.09;
        page.pushOperators(
          pushGraphicsState(), beginText(), setFontAndSize(fontKey, size), setTextRenderingMode(TextRenderingMode.Fill),
          setFillingRgbColor(ink, ink, ink),
          setTextMatrix(scaleX, 0, 0, 1, left, source.height - edit.box.bottom + 1.4 + size * 0.22),
          showText(font.encodeText(`${text} `)), endText(), popGraphicsState(),
        );
      };
      const anchored = new Map<Word, { edit: PdfEdit; index: number }>();
      const unanchored: { edit: PdfEdit; index: number }[] = [];
      for (const [index, edit] of pageEdits.entries()) {
        if (!edit.replacement) continue;
        const first = edit.words?.[0];
        if (first) anchored.set(first, { edit, index });
        else unanchored.push({ edit, index });
      }
      for (const word of source.words) {
        const replacement = anchored.get(word);
        if (replacement) writeReplacement(replacement.edit, replacement.index);
        if (!removed.has(word)) writeRetained(word);
      }
      for (const { edit, index } of unanchored) writeReplacement(edit, index);
      await output.flush();
      page.node.delete(PDFName.of("Annots"));
      original.cleanup();
    }
  } finally {
    canvas.width = canvas.height = 0;
  }
  const bytes = await output.save();
  const inspection = openPdf(bytes.slice());
  try {
    const result = await inspection.promise;
    if (result.numPages !== pages.length) throw new Error("The output has a different page count.");
    for (const [index, source] of pages.entries()) {
      progress(`Checking page ${index + 1} of ${pages.length}…`);
      const page = await result.getPage(index + 1);
      const saved = await pageWords(page);
      if (identifiers.some(rule => findTermOccurrences(saved, rule.text).some(occurrence => matchesReplacement(rule, occurrence)))) {
        throw new Error(`An original identifier is still searchable on page ${index + 1}. Download withheld.`);
      }
      const placeholders = (text: string): string[] => Array.from(text.matchAll(/<[^>]+>/g), match => match[0].replace(/\s+/g, " "));
      const expected = (editsByPage[index] ?? []).flatMap(edit => placeholders(edit.replacement));
      const restored = placeholders(saved.rows.map(rowText).join("\n"));
      if (expected.some(label => restored.filter(found => found === label).length < expected.filter(found => found === label).length)) {
        throw new Error(`A substitution could not be verified on page ${index + 1}. Download withheld.`);
      }
      const locked = locksByPage[index] ?? [];
      for (const word of source.words.filter(word => locked.some(box => containsWordCenter(box, word)))) {
        const baselineTolerance = Math.max(4, (word.box.bottom - word.box.top) * 0.45);
        // Extraction can group consecutive words into a single font run and shift
        // individual bounds slightly. The visible row stays in its original pixels.
        const horizontalTolerance = 5;
        const nearBaseline = saved.words.filter(candidate =>
          Math.abs(candidate.box.bottom - word.box.bottom) <= baselineTolerance && Math.abs(candidate.box.left - word.box.left) <= horizontalTolerance);
        if (!nearBaseline.some(candidate => candidate.text === word.text)) {
          throw new Error(`Protected text changed or moved on page ${index + 1}. Download withheld.`);
        }
      }
      page.cleanup();
    }
    return new Uint8Array(bytes);
  } finally {
    await inspection.destroy();
  }
};
