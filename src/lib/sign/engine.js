import { canonicalJson, hashContent } from "./tokens.js";

/**
 * Template engine.
 *
 * A template body is plain data:
 *   { kind, title, subtitle?, variables: [...], sections: [{ id, title, flag?, blocks: [...] }] }
 * Block types: p, ul, table, kv, note, computed (resolved by the kind builder), pb (page break).
 * Any block may carry `if: "varName"`; it is skipped unless that variable is truthy.
 * Text may contain {{variable}} and **bold**.
 *
 * Rendering produces a frozen `content` object. After an agreement is sent, that content (and
 * its hash) never changes: editing a template only affects agreements created afterwards.
 */

const VAR = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function substitute(text, vars, missing) {
  return String(text ?? "").replace(VAR, (_, key) => {
    const value = vars[key];
    if (value === undefined || value === null || value === "") {
      missing?.add(key);
      return `[${key}]`;
    }
    return String(value);
  });
}

export function renderTemplate(body, vars, computedBuilders = {}) {
  const missing = new Set();
  const sub = (text) => substitute(text, vars, missing);
  const sections = [];
  for (const section of body.sections || []) {
    if (section.if && !vars[section.if]) continue;
    if (section.ifNot && vars[section.ifNot]) continue;
    const blocks = [];
    for (const block of section.blocks || []) {
      if (block.if && !vars[block.if]) continue;
      if (block.ifNot && vars[block.ifNot]) continue;
      switch (block.t) {
        case "p":
        case "note":
          blocks.push({ t: block.t, text: sub(block.text) });
          break;
        case "ul":
          blocks.push({ t: "ul", items: (block.items || []).map((item) => sub(item)).filter((item) => item.trim()) });
          break;
        case "table":
          blocks.push({ t: "table", head: (block.head || []).map(sub), rows: (block.rows || []).map((row) => row.map(sub)), widths: block.widths });
          break;
        case "kv":
          blocks.push({ t: "kv", rows: (block.rows || []).filter((row) => !row.if || vars[row.if]).map((row) => [sub(row.k ?? row[0]), sub(row.v ?? row[1])]) });
          break;
        case "computed": {
          const build = computedBuilders[block.id];
          if (build) blocks.push(...[].concat(build(vars)).filter((b) => !(b.t === "ul" && !(b.items || []).length)));
          break;
        }
        case "pb":
          blocks.push({ t: "pb" });
          break;
        default:
          break;
      }
    }
    if (blocks.length || section.keepEmpty) sections.push({ id: section.id, title: sub(section.title), blocks });
  }
  const content = {
    version: 1,
    template_version: body.version || "",
    kind: body.kind,
    title: sub(body.title),
    subtitle: body.subtitle ? sub(body.subtitle) : "",
    sections,
  };
  return { content, missing: [...missing], hash: hashContent(content) };
}

/** Which required variables are empty? Returns the labels so the admin sees what to complete. */
export function missingRequired(body, inputs) {
  return (body.variables || [])
    .filter((v) => v.required && !hasValue(inputs?.[v.key]))
    .map((v) => v.label || v.key);
}

function hasValue(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (v && typeof v === "object") return Object.keys(v).length > 0;
  return v !== undefined && v !== null && String(v).trim() !== "";
}

/** Plain list of every paragraph, used for search and tests. */
export function contentToText(content) {
  const out = [content.title, content.subtitle];
  for (const section of content.sections || []) {
    out.push(section.title);
    for (const b of section.blocks) {
      if (b.text) out.push(b.text);
      if (b.items) out.push(...b.items);
      if (b.head) out.push(b.head.join(" | "));
      if (b.rows) out.push(...b.rows.map((r) => r.join(" | ")));
    }
  }
  return out.filter(Boolean).join("\n");
}

/** Split text with **bold** markers into runs for the PDF and HTML renderers. */
export function textRuns(text) {
  const runs = [];
  String(text ?? "").split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
    if (!part) return;
    if (part.startsWith("**") && part.endsWith("**")) runs.push({ text: part.slice(2, -2), bold: true });
    else runs.push({ text: part, bold: false });
  });
  return runs;
}

export { canonicalJson, hashContent };
