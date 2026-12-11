import { getSupabaseBrowserClient } from "../../lib/supabase/client";

/** Calls a Milink Sign route with the signed-in user's token. Returns { ok, ...data } or { ok:false, error }. */
export async function signCall(scope, action, body = {}, { raw = false } = {}) {
  const supabase = getSupabaseBrowserClient();
  const { data } = (await supabase?.auth.getSession()) || {};
  const token = data?.session?.access_token;
  if (!token) return { ok: false, error: "Please sign in again." };
  const res = await fetch(`/api/sign/${scope}/${action}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  if (raw && res.ok) return { ok: true, blob: await res.blob() };
  const json = await res.json().catch(() => ({}));
  return res.ok ? json : { ok: false, error: json.error || json.message || "Something went wrong." };
}

export const STATUS = {
  draft: ["Draft", "is-plain"],
  ready_to_send: ["Ready to send", "is-plain"],
  sent: ["Sent", "is-brand"],
  viewed: ["Viewed", "is-brand"],
  recipient_signed: ["Recipient signed", "is-wait"],
  awaiting_milink: ["Needs your signature", "is-wait"],
  completed: ["Completed", "is-go"],
  declined: ["Declined", "is-stop"],
  expired: ["Expired", "is-stop"],
  cancelled: ["Cancelled", "is-plain"],
};

export const fmtDate = (value) => (value ? new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" }).format(new Date(value)) : "");
export const fmtMoney = (cents) => (cents == null ? "" : new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(cents / 100));

/**
 * Opens a file whose address is fetched first. The tab is opened inside the click, so
 * pop-up blockers (Safari, phones) allow it; if a browser still blocks it, the file opens
 * in this tab instead. getUrl returns the address, or "" when there is nothing to open.
 */
export async function openInNewTab(getUrl) {
  const tab = typeof window !== "undefined" ? window.open("", "_blank") : null;
  try {
    const url = await getUrl();
    if (!url) { tab?.close(); return false; }
    if (tab && !tab.closed) { try { tab.opener = null; } catch {} tab.location.href = url; }
    else window.location.assign(url);
    return true;
  } catch (error) {
    tab?.close();
    throw error;
  }
}
