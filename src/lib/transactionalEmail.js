import nodemailer from "nodemailer";
import { randomUUID } from "crypto";

export const getAppUrl = () => {
  // Email links are generated server-side, so they must never use a request
  // origin or browser origin. NEXT_PUBLIC_SITE_URL is the single canonical
  // deployment URL; the localhost fallback exists only for local development.
  const value = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").trim();
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return new URL(withProtocol).origin;
};

const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));
const sentAt = () => new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto", timeZoneName: "short" }).format(new Date());
const businessAddress = () => process.env.BUSINESS_ADDRESS || "MiLink Studio · Canada";

export function renderEmailTemplate({ heading, copy, buttonLabel, href, eyebrow = "MiLink", metadata = [], items = [], align = "left", code = "" }) {
  const center = align === "center";
  // The email client already shows when it arrived, so no "Sent" row.
  const data = [...metadata].filter(([, value]) => value !== undefined && value !== null && value !== "");
  const rows = data.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;border:1px solid #22314e;border-radius:12px;background:#0d1525">${data.map(([key, value]) => `<tr><td style="padding:10px 13px;border-bottom:1px solid #22314e;color:#7f92ad;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.7px">${escapeHtml(key)}</td><td style="padding:10px 13px;border-bottom:1px solid #22314e;color:#edf5ff;font-size:13px;line-height:1.45">${escapeHtml(Array.isArray(value) ? value.join(", ") : value)}</td></tr>`).join("")}</table>` : "";
  const list = items.length ? `<div style="margin:22px 0 0;border:1px solid #22314e;border-radius:12px;background:#0d1525;overflow:hidden">${items.map((item) => `<div style="padding:13px;border-bottom:1px solid #22314e"><a href="${escapeHtml(item.href)}" style="color:#cfe5ff;font-size:14px;font-weight:750;text-decoration:none">${escapeHtml(item.title)}</a><div style="margin-top:5px;color:#9aacbf;font-size:13px;line-height:1.55">${escapeHtml(item.message || "Open your workspace to review this update.")}</div></div>`).join("")}</div>` : "";
  const logoUrl = `${getAppUrl()}/Logo-Navy1.png`;
  // A one-time code shown large on its own line; selecting it picks up the whole code (and phones offer "Copy code").
  const codeBlock = code ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:24px auto 4px;border-collapse:separate"><tr><td style="padding:16px 26px;border:1px solid #2e4a78;border-radius:14px;background:#0d1525"><div style="color:#ffffff;font-family:'SF Mono',Menlo,Consolas,'Courier New',monospace;font-size:36px;font-weight:800;letter-spacing:10px;line-height:1;-webkit-user-select:all;user-select:all">${escapeHtml(code)}</div></td></tr></table><p style="margin:10px 0 0;color:#8ba0bb;font-size:12.5px;line-height:1.5;text-align:center">Tap and hold (or double-click) the code to copy it.</p>` : "";
  const brandHeader = `<table role="presentation" cellpadding="0" cellspacing="0" ${center ? 'align="center" ' : ""}style="border-collapse:collapse${center ? ";margin:0 auto" : ""}"><tr><td style="padding:0 11px 0 0;vertical-align:middle"><img src="${escapeHtml(logoUrl)}" alt="MiLink" height="34" style="display:block;width:auto;height:34px;max-height:36px;border:0;outline:none;text-decoration:none"/></td><td style="vertical-align:middle"><div style="color:#f8fbff;font-family:Inter,Arial,sans-serif;font-size:22px;font-weight:800;letter-spacing:-.8px;line-height:1">Mi<span style="color:#4da8ff">Link</span></div>${eyebrow && eyebrow !== "MiLink" ? `<div style="margin-top:5px;color:#8ba0bb;font-family:Inter,Arial,sans-serif;font-size:11px;font-weight:600;line-height:1.2">${escapeHtml(eyebrow)}</div>` : ""}</td></tr></table>`;
  return `<!doctype html><html><body style="margin:0;background:#0b0f17;color:#edf5ff;font-family:Inter,ui-sans-serif,Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0f17"><tr><td align="center" style="padding:42px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;overflow:hidden;border:1px solid #22314e;border-radius:18px;background:#131b2e"><tr><td ${center ? 'align="center" ' : ""}style="padding:24px 32px 16px;border-bottom:1px solid #22314e">${brandHeader}</td></tr><tr><td style="padding:30px 32px${center ? ";text-align:center" : ""}"><h1 style="margin:0;color:#ffffff;font-size:27px;line-height:1.2;letter-spacing:-.55px">${escapeHtml(heading)}</h1><p style="margin:15px 0 0;color:#c4d0df;font-size:15px;line-height:1.7">${escapeHtml(copy)}</p>${codeBlock}<div style="text-align:left">${rows}${list}</div><p style="margin:27px 0 0${center ? ";text-align:center" : ""}"><a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 26px;border-radius:10px;background:#4da8ff;color:#06152b;text-decoration:none;font-size:15px;font-weight:800">${escapeHtml(buttonLabel)}</a></p></td></tr><tr><td style="padding:21px 32px;border-top:1px solid #22314e"><p style="margin:0;color:#71829b;font-size:11px;line-height:1.65">© 2026 MiLink · All rights reserved<br/>${escapeHtml(businessAddress())}<br/>Sent by MiLink about your work with us. Questions? Email info@milink.ca.</p></td></tr></table></td></tr></table></body></html>`;
}

export function renderPlainText({ heading, copy, buttonLabel, href, items = [] }) {
  const updates = items.length ? `\n\nUpdates:\n${items.map((item, index) => `${index + 1}. ${item.title}${item.message ? ` — ${item.message}` : ""}\n${item.href}`).join("\n\n")}` : "";
  return `MiLink\n\n${heading}\n\n${copy}${updates}\n\n${buttonLabel}: ${href}\n\n© 2026 MiLink · All rights reserved\n${businessAddress()}\nSent by MiLink about your work with us. Questions? Email info@milink.ca.`;
}

export async function sendWithSmtp({ to, subject, html, text, fromName = "MiLink Team", fromEmail, attachments }) {
  const smtpPassword = process.env.SMTP_PASS;
  if (!process.env.SMTP_USER || !smtpPassword) {
    console.info(`[email:mock] ${subject} → ${to}`);
    return { mocked: true };
  }
  const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST || "smtp.gmail.com", port: Number(process.env.SMTP_PORT) || 465, secure: true, auth: { user: process.env.SMTP_USER, pass: smtpPassword } });
  return transport.sendMail({ from: `"${fromName}" <${fromEmail || process.env.SMTP_FROM_EMAIL || "info@milink.ca"}>`, replyTo: process.env.REPLY_TO_EMAIL || "info@milink.ca", to, subject, text, html, attachments, headers: { "X-Entity-Ref-ID": randomUUID(), "X-Priority": "3", Precedence: "bulk" } });
}
