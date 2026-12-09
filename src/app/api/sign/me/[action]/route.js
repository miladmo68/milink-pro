import { getSignWorkflow } from "../../../../../lib/sign/server.js";
import { authenticate, json, readJson } from "../../auth.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Agreements for a signed-in portal member: only their own, found by account or by the email the agreement was sent to. */
export async function POST(request, { params }) {
  const auth = await authenticate(request);
  if (!auth) return json({ error: "Sign in to continue." }, 401);
  const body = (await readJson(request, 20_000)) || {};
  const email = String(auth.user.email || "").toLowerCase();
  const wf = getSignWorkflow();
  try {
    if (params.action === "list") return json({ ok: true, items: await wf.listForMember(auth.user.id, email) });
    if (params.action === "link") { const r = await wf.memberLink(auth.user.id, email, String(body.id)); return json(r, r.ok ? 200 : 400); }
    if (params.action === "download") {
      const url = await wf.memberDownload(auth.user.id, email, String(body.id), body.kind);
      return url ? json({ ok: true, url }) : json({ error: "That file is not available." }, 404);
    }
    return json({ error: "Unknown action." }, 404);
  } catch (error) {
    console.error("Milink Sign member action failed", error);
    return json({ error: "Something went wrong." }, 500);
  }
}
