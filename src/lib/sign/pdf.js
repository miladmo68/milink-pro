import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { textRuns } from "./engine.js";

// US Letter (Canada's common business paper size).
const PAGE = { w: 612, h: 792 };
const M = { l: 56, r: 56, t: 64, b: 62 };
const CONTENT_W = PAGE.w - M.l - M.r;
const NAVY = rgb(0.043, 0.075, 0.133);
const BLUE = rgb(0.039, 0.361, 1);
const GRAY = rgb(0.4, 0.45, 0.53);
const LIGHT = rgb(0.93, 0.95, 0.98);
const LINE = rgb(0.8, 0.84, 0.9);

let logoCache;
async function logoBytes() {
  if (logoCache !== undefined) return logoCache;
  try {
    logoCache = await readFile(path.join(process.cwd(), "public", "Logo-Navy1.png"));
  } catch {
    logoCache = null;
  }
  return logoCache;
}

async function makeFonts(doc) {
  return {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    script: await doc.embedFont(StandardFonts.TimesRomanItalic),
  };
}

/** Standard PDF fonts only cover WinAnsi; replace anything else so drawing never throws. */
function safe(font, text) {
  const set = new Set(font.getCharacterSet());
  let out = "";
  for (const ch of String(text ?? "").replace(/ /g, " ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/→/g, "->").replace(/[\r\t]/g, " ")) {
    out += set.has(ch.codePointAt(0)) ? ch : "?";
  }
  return out;
}

class Writer {
  constructor(doc, fonts, meta) {
    this.doc = doc;
    this.f = fonts;
    this.meta = meta;
    this.pages = [];
    this.page = null;
    this.y = 0;
    this.logo = null;
  }

  async init() {
    const bytes = await logoBytes();
    if (bytes) this.logo = await this.doc.embedPng(bytes);
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([PAGE.w, PAGE.h]);
    this.pages.push(this.page);
    this.y = PAGE.h - M.t;
    // Header
    if (this.logo) {
      const h = 22;
      const w = (this.logo.width / this.logo.height) * h;
      this.page.drawImage(this.logo, { x: M.l, y: PAGE.h - 44, width: w, height: h });
    }
    this.page.drawText("milink.ca  |  info@milink.ca", { x: PAGE.w - M.r - this.f.regular.widthOfTextAtSize("milink.ca  |  info@milink.ca", 8.5), y: PAGE.h - 36, size: 8.5, font: this.f.regular, color: GRAY });
    this.page.drawLine({ start: { x: M.l, y: PAGE.h - 52 }, end: { x: PAGE.w - M.r, y: PAGE.h - 52 }, thickness: 0.6, color: LINE });
    this.y = PAGE.h - 78;
  }

  ensure(h) {
    if (this.y - h < M.b) this.newPage();
  }

  wrap(runs, size, width) {
    const lines = [];
    let line = [];
    let w = 0;
    const space = this.f.regular.widthOfTextAtSize(" ", size);
    for (const run of runs) {
      const font = run.bold ? this.f.bold : this.f.regular;
      const words = safe(font, run.text).split(/(\s+)/).filter((x) => x.length);
      for (const word of words) {
        if (/^\s+$/.test(word)) {
          if (line.length) {
            line.push({ text: " ", bold: run.bold });
            w += space;
          }
          continue;
        }
        const ww = font.widthOfTextAtSize(word, size);
        if (w + ww > width && line.length) {
          while (line.length && line[line.length - 1].text === " ") line.pop();
          lines.push(line);
          line = [];
          w = 0;
        }
        line.push({ text: word, bold: run.bold });
        w += ww;
      }
    }
    while (line.length && line[line.length - 1].text === " ") line.pop();
    if (line.length) lines.push(line);
    return lines;
  }

  drawLine(parts, x, y, size, color = NAVY) {
    let cx = x;
    for (const part of parts) {
      const font = part.bold ? this.f.bold : this.f.regular;
      this.page.drawText(part.text, { x: cx, y, size, font, color });
      cx += font.widthOfTextAtSize(part.text, size);
    }
  }

  measureParagraph(text, { size = 10, leading = 14.2, indent = 0 } = {}) {
    return this.wrap(textRuns(text), size, CONTENT_W - indent).length * leading;
  }

  paragraph(text, { size = 10, leading = 14.2, indent = 0, gap = 7, color = NAVY } = {}) {
    const lines = this.wrap(textRuns(text), size, CONTENT_W - indent);
    const room = this.y - M.b;
    const height = lines.length * leading;
    // Keep short paragraphs whole; let long ones break, but never leave fewer than two lines at the bottom of a page.
    if (height > room && (lines.length <= 12 || room < leading * 2)) this.newPage();
    for (const line of lines) {
      this.ensure(leading);
      this.y -= leading;
      this.drawLine(line, M.l + indent, this.y + 3.4, size, color);
    }
    this.y -= gap;
  }

  bullets(items) {
    for (const item of items) {
      const lines = this.wrap(textRuns(item), 10, CONTENT_W - 18);
      if (lines.length * 14.2 > this.y - M.b && lines.length <= 12) this.newPage();
      lines.forEach((line, i) => {
        this.ensure(14.2);
        this.y -= 14.2;
        if (i === 0) this.page.drawCircle({ x: M.l + 7, y: this.y + 6.4, size: 1.6, color: BLUE });
        this.drawLine(line, M.l + 18, this.y + 3.4, 10);
      });
      this.y -= 2.5;
    }
    this.y -= 4;
  }

  heading(number, title) {
    this.ensure(70);
    this.y -= 6;
    const label = number ? `${number}. ${title}` : title;
    this.y -= 16;
    this.page.drawRectangle({ x: M.l, y: this.y - 3, width: 3, height: 15, color: BLUE });
    this.page.drawText(safe(this.f.bold, label), { x: M.l + 10, y: this.y, size: 12.5, font: this.f.bold, color: NAVY });
    this.y -= 12;
  }

  table(head, rows, widths, { noHead = false } = {}) {
    const total = CONTENT_W;
    const cols = (widths && widths.length === head.length ? widths : head.map(() => 1 / head.length)).map((w) => w * total);
    const size = 9.4;
    const leading = 12.4;
    const pad = 6;
    const measure = (cells, bold) => Math.max(...cells.map((cell, i) => this.wrap(textRuns(cell).map((r) => ({ ...r, bold: bold || r.bold })), size, cols[i] - pad * 2).length)) * leading + pad * 2 - 2;
    const drawRow = (cells, { fill, bold }) => {
      const h = measure(cells, bold);
      this.ensure(h + 2);
      const top = this.y;
      if (fill) this.page.drawRectangle({ x: M.l, y: top - h, width: total, height: h, color: fill });
      let x = M.l;
      cells.forEach((cell, i) => {
        const lines = this.wrap(textRuns(cell).map((r) => ({ ...r, bold: bold || r.bold })), size, cols[i] - pad * 2);
        lines.forEach((line, li) => this.drawLine(line, x + pad, top - pad - leading * (li + 1) + 3.6, size));
        x += cols[i];
      });
      this.page.drawLine({ start: { x: M.l, y: top - h }, end: { x: M.l + total, y: top - h }, thickness: 0.5, color: LINE });
      this.y = top - h;
    };
    // Keep a short table on one page: move it to the next page if it would be split.
    const all = (noHead ? [] : [[head, true]]).concat(rows.map((r) => [r, false]));
    const height = all.reduce((sum, [cells, bold]) => sum + measure(cells, bold), 0);
    if (height < PAGE.h - M.t - M.b - 120 && this.y - height < M.b) this.newPage();
    this.ensure(40);
    this.page.drawLine({ start: { x: M.l, y: this.y }, end: { x: M.l + total, y: this.y }, thickness: 0.5, color: LINE });
    if (!noHead) drawRow(head, { fill: LIGHT, bold: true });
    rows.forEach((row) => drawRow(row, {}));
    this.y -= 12;
  }

  kv(rows) {
    this.table(["", ""], rows, [0.24, 0.76], { noHead: true });
  }

  note(text) {
    const lines = this.wrap(textRuns(text), 8.6, CONTENT_W);
    for (const line of lines) {
      this.ensure(12);
      this.y -= 12;
      let cx = M.l;
      for (const part of line) {
        this.page.drawText(part.text, { x: cx, y: this.y + 3, size: 8.6, font: this.f.italic, color: GRAY });
        cx += this.f.italic.widthOfTextAtSize(part.text, 8.6);
      }
    }
    this.y -= 8;
  }

  footers(label) {
    const total = this.pages.length;
    this.pages.forEach((page, i) => {
      page.drawLine({ start: { x: M.l, y: 46 }, end: { x: PAGE.w - M.r, y: 46 }, thickness: 0.5, color: LINE });
      page.drawText(safe(this.f.regular, label), { x: M.l, y: 32, size: 8, font: this.f.regular, color: GRAY });
      const right = `Page ${i + 1} of ${total}`;
      page.drawText(right, { x: PAGE.w - M.r - this.f.regular.widthOfTextAtSize(right, 8), y: 32, size: 8, font: this.f.regular, color: GRAY });
    });
  }
}

function setMeta(doc, { title, reference, createdAt, subject }) {
  doc.setTitle(`${title} (${reference})`);
  doc.setAuthor("Milink Digital Agency");
  doc.setCreator("Milink Sign");
  doc.setProducer("Milink Sign");
  doc.setSubject(subject || "Agreement");
  doc.setKeywords([reference]);
  const date = createdAt ? new Date(createdAt) : new Date(0);
  doc.setCreationDate(date);
  doc.setModificationDate(date);
}

/**
 * Where the recipient's fields sit on the signature page (PDF points, origin bottom-left), recorded on every draw.
 * The signature page always starts on a fresh page, so these positions are the same for every agreement.
 */
export const SIGNATURE_LAYOUT = { page: { w: PAGE.w, h: PAGE.h }, recipient: null };

/** The signature page is generated at fixed coordinates, so signatures always land exactly where the blanks were. */
function drawSignaturePage(w, { parties, signatures = {}, reference, docHash }) {
  w.newPage();
  w.heading("", "Signatures");
  w.paragraph("Both parties sign electronically. The recipient signs first; Milink countersigns afterwards. Signing dates are recorded by the server in Coordinated Universal Time (UTC).", { gap: 14 });
  const blocks = [
    { key: "recipient", title: parties.recipient.heading || "Signatory", ...parties.recipient },
    { key: "milink", title: "Milink Digital Agency", ...parties.milink },
  ];
  for (const block of blocks) {
    w.ensure(190);
    const top = w.y;
    w.page.drawRectangle({ x: M.l, y: top - 168, width: CONTENT_W, height: 168, borderColor: LINE, borderWidth: 0.8, color: rgb(1, 1, 1) });
    w.page.drawText(safe(w.f.bold, block.title.toUpperCase()), { x: M.l + 14, y: top - 22, size: 10.5, font: w.f.bold, color: BLUE });
    const rows = [["Name", signatures[block.key]?.name || block.name || ""], ["Title", block.title_line || ""], ["Email", block.email || ""]].filter((r) => r[1]);
    rows.forEach(([k, v], i) => {
      w.page.drawText(k, { x: M.l + 14, y: top - 42 - i * 14, size: 9, font: w.f.regular, color: GRAY });
      w.page.drawText(safe(w.f.regular, v), { x: M.l + 70, y: top - 42 - i * 14, size: 9.5, font: w.f.regular, color: NAVY });
    });
    const sig = signatures[block.key];
    const boxX = M.l + 14;
    const boxY = top - 150;
    if (block.key === "recipient") {
      SIGNATURE_LAYOUT.recipient = {
        name: { x: M.l + 66, y: top - 47, w: 300, h: 17 },
        signature: { x: boxX, y: boxY + 9, w: 250, h: 50 },
        date: { x: boxX + 280, y: boxY + 9, w: 160, h: 22 },
      };
    }
    w.page.drawText("Signature", { x: boxX, y: boxY + 62, size: 8, font: w.f.regular, color: GRAY });
    w.page.drawLine({ start: { x: boxX, y: boxY + 8 }, end: { x: boxX + 250, y: boxY + 8 }, thickness: 0.7, color: NAVY });
    w.page.drawText("Date (UTC)", { x: boxX + 280, y: boxY + 62, size: 8, font: w.f.regular, color: GRAY });
    w.page.drawLine({ start: { x: boxX + 280, y: boxY + 8 }, end: { x: boxX + 440, y: boxY + 8 }, thickness: 0.7, color: NAVY });
    if (sig) {
      if (sig.image) {
        const scale = Math.min(246 / sig.image.width, 52 / sig.image.height, 1);
        w.page.drawImage(sig.image, { x: boxX + 2, y: boxY + 12, width: sig.image.width * scale, height: sig.image.height * scale });
      } else if (sig.typed) {
        w.page.drawText(safe(w.f.script, sig.typed), { x: boxX + 4, y: boxY + 18, size: 26, font: w.f.script, color: NAVY, maxWidth: 246 });
      }
      w.page.drawText(sig.signedAtText, { x: boxX + 282, y: boxY + 14, size: 9.5, font: w.f.regular, color: NAVY });
      w.page.drawText(safe(w.f.regular, `Signed electronically by ${sig.name}`), { x: boxX, y: boxY - 6, size: 8, font: w.f.italic, color: GRAY });
    }
    w.y = top - 186;
  }
  w.note(`Document ID: ${reference}. Content fingerprint (SHA-256, first 24 characters): ${String(docHash || "").slice(0, 24)}.`);
}

const utcText = (date) => {
  if (!date) return "";
  const d = new Date(date);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
};
export { utcText };

async function prepareSignatures(doc, signatures = {}) {
  const out = {};
  for (const [key, sig] of Object.entries(signatures)) {
    if (!sig) continue;
    out[key] = { name: sig.name, signedAtText: utcText(sig.signedAt) };
    if (sig.method === "draw" && sig.imageBytes) {
      const image = await doc.embedPng(sig.imageBytes);
      out[key].image = image;
    } else out[key].typed = sig.name;
  }
  return out;
}

/** Renders a template-based agreement (with or without signatures) to PDF bytes. Deterministic for equal input. */
export async function renderAgreementPdf({ content, reference, parties, signatures, createdAt, docHash }) {
  const doc = await PDFDocument.create();
  const fonts = await makeFonts(doc);
  setMeta(doc, { title: content.title, reference, createdAt, subject: content.kind });
  const w = new Writer(doc, fonts, {});
  await w.init();

  // The title wraps onto as many lines as it needs, and everything below moves down with it.
  const titleLines = w.wrap(textRuns(content.title).map((r) => ({ ...r, bold: true })), 21, CONTENT_W);
  titleLines.forEach((line, i) => w.drawLine(line, M.l, w.y - 10 - i * 25, 21, NAVY));
  w.y -= 34 + (titleLines.length - 1) * 25;
  if (content.subtitle) {
    w.paragraph(content.subtitle, { size: 10.5, color: GRAY, gap: 4 });
  }
  w.paragraph(`Agreement reference: **${reference}**`, { size: 9.5, color: GRAY, gap: 10 });

  content.sections.forEach((section, index) => {
    const first = section.blocks?.[0];
    const second = section.blocks?.[1];
    const tableNext = ["table", "kv", "computed"].includes(second?.t);
    if (first?.t === "p") w.ensure(46 + Math.min(w.measureParagraph(first.text), 12 * 14.2) + (tableNext ? 130 : 0));
    else if (["table", "kv", "computed"].includes(first?.t)) w.ensure(176);
    w.heading(index + 1, section.title);
    for (const block of section.blocks) {
      if (block.t === "p") w.paragraph(block.text);
      else if (block.t === "ul") w.bullets(block.items);
      else if (block.t === "table") w.table(block.head, block.rows, block.widths);
      else if (block.t === "kv") w.kv(block.rows);
      else if (block.t === "note") w.note(block.text);
      else if (block.t === "pb") w.newPage();
    }
  });

  drawSignaturePage(w, { parties, signatures: await prepareSignatures(doc, signatures), reference, docHash });
  w.footers(`${reference}  |  ${content.title}`);
  return doc.save({ useObjectStreams: false });
}

/** Uploaded PDF: keep every original page untouched and append the signature page. */
export async function appendSignaturePage({ baseBytes, title, reference, parties, signatures, createdAt, docHash }) {
  const base = await PDFDocument.load(baseBytes, { ignoreEncryption: false, updateMetadata: false });
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(base, base.getPageIndices());
  pages.forEach((p) => doc.addPage(p));
  const fonts = await makeFonts(doc);
  setMeta(doc, { title, reference, createdAt, subject: "Uploaded agreement" });
  const w = new Writer(doc, fonts, {});
  await w.init();
  // `init` already added a blank page; drawSignaturePage adds the real one, so drop the blank one.
  doc.removePage(doc.getPageCount() - 1);
  w.pages = [];
  drawSignaturePage(w, { parties, signatures: await prepareSignatures(doc, signatures), reference, docHash });
  w.footers(`${reference}  |  Signature page`);
  return doc.save({ useObjectStreams: false });
}

/** Certificate of Completion: who signed what, when, and the integrity fingerprints. */
export async function renderCertificatePdf({ reference, title, status, docHash, finalHash, signers, events, createdAt, generatedAt }) {
  const doc = await PDFDocument.create();
  const fonts = await makeFonts(doc);
  setMeta(doc, { title: "Certificate of Completion", reference, createdAt: generatedAt || createdAt, subject: "Certificate of Completion" });
  const w = new Writer(doc, fonts, {});
  await w.init();
  w.page.drawText("Certificate of Completion", { x: M.l, y: w.y - 10, size: 21, font: fonts.bold, color: NAVY });
  w.y -= 34;
  w.paragraph("This certificate records the electronic signing of the agreement below. It is a tamper-evident record of the signing process, not a certificate-based digital signature.", { size: 9.5, color: GRAY, gap: 10 });

  w.heading("", "Agreement");
  w.kv([["Reference", reference], ["Title", title], ["Status", status], ["Document fingerprint (SHA-256)", docHash || ""], ["Signed PDF fingerprint (SHA-256)", finalHash || "Calculated when the signed PDF is generated"]]);
  w.heading("", "Signers");
  w.table(["Role", "Name and email", "Email verified", "Signed (UTC)", "Method"], signers.map((s) => [s.role, `${s.name}\n${s.email}`.replace("\n", " | "), s.verifiedAt ? utcText(s.verifiedAt) : "Authenticated admin", utcText(s.signedAt), s.method === "draw" ? "Drawn" : "Typed and adopted"]), [0.15, 0.31, 0.2, 0.19, 0.15]);
  w.heading("", "Audit trail");
  w.table(["#", "Time (UTC)", "Event", "Actor"], events.map((e) => [String(e.seq), utcText(e.at), e.label, e.actor]), [0.07, 0.25, 0.4, 0.28]);
  w.note("Network address and browser details are recorded for signing events only, to help show who signed. They are stored privately and are not shown on this certificate.");
  w.footers(`${reference}  |  Certificate of Completion`);
  return doc.save({ useObjectStreams: false });
}

export const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Accepts only a real PNG within size limits for drawn signatures (a plain image, no biometric data). */
export function decodeSignaturePng(dataUrl, maxBytes = 300_000) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!match) return null;
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length < 100 || bytes.length > maxBytes) return null;
  if (!PNG_MAGIC.every((b, i) => bytes[i] === b)) return null;
  return bytes;
}

/** A one-page PDF holding only the last page of `bytes` (the signature page), used for the live signing preview. */
export async function lastPageOnly(bytes) {
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const [page] = await out.copyPages(src, [src.getPageCount() - 1]);
  out.addPage(page);
  return out.save();
}
