import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";

export interface LocalDocument {
  original: File;
  text: string;
  createSanitized(text: string): Promise<File>;
}

const MAX_DOCUMENT_BYTES = 20_000_000;
const xmlParser = (): DOMParser => new DOMParser();
const xmlSerializer = (): XMLSerializer => new XMLSerializer();

const renamed = (name: string, extension?: string): string => {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const currentExtension = dot > 0 ? name.slice(dot) : "";
  return `${base}-anonymized${extension ?? currentExtension}`;
};

const textNodesWithin = (element: Element): Element[] =>
  Array.from(element.getElementsByTagNameNS("*", "t"));

const replaceGroupedText = (groups: Element[][], sanitized: string): void => {
  const replacements = sanitized.split("\n");
  groups.forEach((nodes, index) => {
    const first = nodes[0];
    if (!first) return;
    first.textContent = replacements[index] ?? "";
    nodes.slice(1).forEach((node) => { node.textContent = ""; });
  });
};

const parseDocx = async (file: File): Promise<LocalDocument> => {
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const path = "word/document.xml";
  const source = archive[path];
  if (!source) throw new Error("This Word document has no readable main document.");
  const document = xmlParser().parseFromString(strFromU8(source), "application/xml");
  const groups = Array.from(document.getElementsByTagNameNS("*", "p"))
    .map(textNodesWithin)
    .filter((nodes) => nodes.length > 0);
  const text = groups.map((nodes) => nodes.map((node) => node.textContent ?? "").join("")).join("\n");
  return {
    original: file,
    text,
    createSanitized: async (sanitized) => {
      replaceGroupedText(groups, sanitized);
      archive[path] = strToU8(xmlSerializer().serializeToString(document));
      return new File([zipSync(archive, { level: 6 })], renamed(file.name), {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
    },
  };
};

type XmlPart = { path: string; document: Document; groups: Element[][] };

const parseXlsx = async (file: File): Promise<LocalDocument> => {
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const parts: XmlPart[] = [];
  const sharedPath = "xl/sharedStrings.xml";
  const shared = archive[sharedPath];
  if (shared) {
    const document = xmlParser().parseFromString(strFromU8(shared), "application/xml");
    const groups = Array.from(document.getElementsByTagNameNS("*", "si"))
      .map(textNodesWithin)
      .filter((nodes) => nodes.length > 0);
    if (groups.length > 0) parts.push({ path: sharedPath, document, groups });
  }
  for (const [path, bytes] of Object.entries(archive)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(path)) continue;
    const document = xmlParser().parseFromString(strFromU8(bytes), "application/xml");
    const groups = Array.from(document.getElementsByTagNameNS("*", "is"))
      .map(textNodesWithin)
      .filter((nodes) => nodes.length > 0);
    if (groups.length > 0) parts.push({ path, document, groups });
  }
  const allGroups = parts.flatMap((part) => part.groups);
  const text = allGroups.map((nodes) => nodes.map((node) => node.textContent ?? "").join("")).join("\n");
  if (!text.trim()) throw new Error("This spreadsheet has no locally readable text cells.");
  return {
    original: file,
    text,
    createSanitized: async (sanitized) => {
      const replacements = sanitized.split("\n");
      let cursor = 0;
      for (const part of parts) {
        const count = part.groups.length;
        replaceGroupedText(part.groups, replacements.slice(cursor, cursor + count).join("\n"));
        cursor += count;
        archive[part.path] = strToU8(xmlSerializer().serializeToString(part.document));
      }
      return new File([zipSync(archive, { level: 6 })], renamed(file.name), {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    },
  };
};

const wrapLine = (line: string, maxCharacters = 92): string[] => {
  const words = line.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxCharacters && current) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
};

const makeTextPdf = async (text: string): Promise<Uint8Array> => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const safeText = text.normalize("NFKD").replace(/[^\x20-\x7E\n]/g, "?");
  const lines = safeText.split("\n").flatMap((line) => wrapLine(line));
  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 54;
  const fontSize = 10;
  const lineHeight = 14;
  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  for (const line of lines) {
    if (y < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    page.drawText(line, { x: margin, y, size: fontSize, font, color: rgb(0.1, 0.13, 0.15), maxWidth: pageWidth - margin * 2 });
    y -= lineHeight;
  }
  return pdf.save();
};

const parsePdf = async (file: File): Promise<LocalDocument> => {
  if (typeof chrome !== "undefined" && chrome.runtime?.getURL) {
    GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("pdf.worker.min.mjs");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await getDocument({ data: bytes }).promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.flatMap((item) => "str" in item ? [item.str] : []).join(" "));
  }
  const text = pages.join("\n");
  if (!text.trim()) throw new Error("This PDF has no extractable text. Scanned PDFs require local OCR.");
  return {
    original: file,
    text,
    createSanitized: async (sanitized) => {
      const output = await makeTextPdf(sanitized);
      const buffer = output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength) as ArrayBuffer;
      return new File([buffer], renamed(file.name, ".pdf"), { type: "application/pdf" });
    },
  };
};

const parsePlainText = async (file: File): Promise<LocalDocument> => {
  const text = await file.text();
  return {
    original: file,
    text,
    createSanitized: async (sanitized) => new File([sanitized], renamed(file.name), { type: file.type || "text/plain" }),
  };
};

export const parseLocalDocument = async (file: File): Promise<LocalDocument> => {
  if (file.size > MAX_DOCUMENT_BYTES) throw new Error("Documents larger than 20 MB are not processed locally yet.");
  const lowerName = file.name.toLocaleLowerCase();
  if (lowerName.endsWith(".pdf") || file.type === "application/pdf") return parsePdf(file);
  if (lowerName.endsWith(".docx") || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return parseDocx(file);
  if (lowerName.endsWith(".xlsx") || file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return parseXlsx(file);
  if (/^(?:text\/|application\/(?:json|xml))/.test(file.type) || /\.(?:txt|md|csv|json|xml)$/i.test(file.name)) return parsePlainText(file);
  throw new Error("Only text, PDF, DOCX, and XLSX attachments are supported for local scrubbing.");
};
