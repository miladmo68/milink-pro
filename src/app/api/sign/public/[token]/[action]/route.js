import { createHash } from "node:crypto";
import { getSignWorkflow } from "../../../../../../lib/sign/server.js";
import { json, readJson } from "../../../auth.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookieName = (token) => `ms_${createHash("sha256").update(token).digest("hex").slice(0, 16)}`;
const readCookie = (request, name) => (request.headers.get("cookie") || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.[1] || "";
const clientIp = (request) => (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;
const sameOrigin = (request) => {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === request.headers.get("host"); } catch { return false; }
};
const status = (r) => (r.ok ? 200 : ["invalid_link", "expired", "cancelled", "declined"].includes(r.code) ? 410 : r.code === "rate_limited" ? 429 : r.code === "unverified" ? 401 : 400);

async function handle(request, { params }) {
  const { token, action } = params;
  const wf = getSignWorkflow();
  const session = readCookie(request, cookieName(token));
  try {
    if (request.method === "GET") {
      if (action === "info") { const r = await wf.publicInfo(token); return json(r, status(r)); }
      if (action === "document" || action === "pdf") {
        const r = await wf.getDocument(token, session, { ip: clientIp(request) });
        if (!r.ok) return json(r, status(r));
        if (action === "pdf") return new Response(r.pdf, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${r.reference}.pdf"`, "cache-control": "no-store" } });
        const { pdf, ...rest } = r;
        return json(rest);
      }
      return json({ error: "Unknown action." }, 404);
    }
    if (!sameOrigin(request)) return json({ error: "Blocked." }, 403);
    const body = await readJson(request, 600_000);
    if (body === null) return json({ error: "That request is too large." }, 413);
    if (action === "otp") { const r = await wf.requestOtp(token); return json(r, status(r)); }
    if (action === "verify") {
      const r = await wf.verifyOtp(token, body.code);
      if (!r.ok) return json(r, status(r));
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      return json({ ok: true }, 200, { "set-cookie": `${cookieName(token)}=${r.session}; Path=/api/sign/public; HttpOnly; SameSite=Strict; Max-Age=7200${secure}` });
    }
    if (action === "sign") { const r = await wf.signAsRecipient(token, session, { typedName: body.typedName, signature: body.signature, consent: body.consent === true, depositAck: body.depositAck === true, ip: clientIp(request), userAgent: request.headers.get("user-agent") }); return json(r, status(r)); }
    if (action === "preview-signature") {
      const r = await wf.signaturePreview(token, session, { typedName: body.typedName, signature: body.signature });
      if (!r.ok) return json(r, status(r));
      return new Response(r.pdf, { headers: { "content-type": "application/pdf", "cache-control": "no-store" } });
    }
    if (action === "decline") { const r = await wf.decline(token, session, body.reason); return json(r, status(r)); }
    return json({ error: "Unknown action." }, 404);
  } catch (error) {
    console.error(`Milink Sign public ${action} failed`, error);
    return json({ error: "Something went wrong. Please try again in a moment." }, 500);
  }
}
export const GET = handle;
export const POST = handle;
