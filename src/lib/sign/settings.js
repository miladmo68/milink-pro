import { BUSINESS } from "../../config/business.js";

/** Defaults for Milink Sign. Admin edits are stored in sign_settings and merged over these. */
export const SIGN_DEFAULTS = {
  display_name: "Milink Digital Agency",
  legal_entity: "Milink Digital Agency",
  rep_title: "Authorized Representative",
  milink_email: BUSINESS.email,
  currency: "CAD",
  initial_percent: 50,
  hosting_default_cents: 10000,
  link_expiry_days: 14,
  reminder_days: [3, 7],
  otp_minutes: 10,
  session_hours: 2,
  timezone: "America/Toronto",
  notify_emails: [BUSINESS.email],
  card_extra_percent: BUSINESS.cardExtraPercent,
  retention_years: 7,
};

export async function loadSettings(store) {
  const saved = await store.getSettings();
  return { ...SIGN_DEFAULTS, ...saved };
}

export function validateSettings(input) {
  const errors = [];
  const out = { ...input };
  if ("initial_percent" in out) {
    const n = Number(out.initial_percent);
    if (!Number.isFinite(n) || n <= 0 || n > 100) errors.push("Initial payment must be between 1 and 100 percent.");
    out.initial_percent = n;
  }
  if ("link_expiry_days" in out) {
    const n = Math.round(Number(out.link_expiry_days));
    if (!Number.isFinite(n) || n < 1 || n > 90) errors.push("Link expiry must be between 1 and 90 days.");
    out.link_expiry_days = n;
  }
  if ("hosting_default_cents" in out) {
    const n = Math.round(Number(out.hosting_default_cents));
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) errors.push("Hosting default is not a valid amount.");
    out.hosting_default_cents = n;
  }
  if ("notify_emails" in out) {
    const list = (Array.isArray(out.notify_emails) ? out.notify_emails : String(out.notify_emails).split(/[,\s]+/)).map((e) => e.trim()).filter(Boolean);
    if (!list.length || list.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) errors.push("Notification emails must be valid addresses.");
    out.notify_emails = list;
  }
  return { errors, value: out };
}
