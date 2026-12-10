import { getSignWorkflow } from "../../../../../lib/sign/server.js";
import { loadSettings, validateSettings } from "../../../../../lib/sign/settings.js";
import { verifyEventChain } from "../../../../../lib/sign/chain.js";
import { PACKAGES, CLIENT_VARIABLES } from "../../../../../lib/sign/templates/client-website.js";
import { PARTNER_VARIABLES } from "../../../../../lib/sign/templates/partner-sales.js";
import { authenticate, json, readJson } from "../../auth.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statusOf = (r) => (r.ok ? 200 : r.code === "not_found" ? 404 : 400);

export async function POST(request, { params }) {
  const { action } = params;
  const auth = await authenticate(request);
  if (!auth) return json({ error: "Sign in to continue." }, 401);
  if (!auth.isAdmin) return json({ error: "Only Milink administrators can manage agreements." }, 403);
  const body = await readJson(request, 4_500_000);
  if (body === null) return json({ error: "That request is too large." }, 413);
  const wf = getSignWorkflow();
  const actor = { id: auth.user.id, label: auth.user.email || "Admin" };
  try {
    switch (action) {
      case "dashboard": return json({ ok: true, ...(await wf.dashboard()), isMemory: wf.isMemory });
      case "list": return json({ ok: true, items: await wf.list(body) });
      case "detail": {
        const d = await wf.detail(String(body.id));
        return d ? json({ ok: true, ...d, chain: verifyEventChain(d.events) }) : json({ error: "Agreement not found." }, 404);
      }
      case "form-config": return json({ ok: true, packages: PACKAGES, clientVariables: CLIENT_VARIABLES, partnerVariables: PARTNER_VARIABLES, settings: await loadSettings(wf.store) });
      case "create": { const r = await wf.createDraft({ kind: body.kind, inputs: body.inputs || {}, actor }); return json(r, statusOf(r)); }
      case "update": { const r = await wf.updateDraft(String(body.id), { inputs: body.inputs || {}, actor }); return json(r, statusOf(r)); }
      case "create-upload": {
        const bytes = Buffer.from(String(body.pdfBase64 || ""), "base64");
        const r = await wf.createFromUpload({ title: body.title, category: body.category, pdfBytes: bytes, recipient: body.recipient, actor });
        return json(r, statusOf(r));
      }
      case "duplicate": { const r = await wf.duplicate(String(body.id), actor); return json(r, statusOf(r)); }
      case "send": { const r = await wf.send(String(body.id), actor); return json(r, statusOf(r)); }
      case "resend": { const r = await wf.resend(String(body.id), actor); return json(r, statusOf(r)); }
      case "remind": { const r = await wf.remind(String(body.id), actor); return json(r, statusOf(r)); }
      case "copy-link": { const r = await wf.copyLink(String(body.id), actor); return json(r, statusOf(r)); }
      case "cancel": { const r = await wf.cancel(String(body.id), actor, body.reason); return json(r, statusOf(r)); }
      case "delete": { const r = await wf.remove(String(body.id), actor, { confirmReference: body.confirmReference }); return json(r, statusOf(r)); }
      case "archive": { const r = await wf.archive(String(body.id), actor); return json(r, statusOf(r)); }
      case "countersign": { const r = await wf.countersign(String(body.id), { actor, signature: body.signature, name: body.name }); return json(r, statusOf(r)); }
      case "download-url": { const url = await wf.downloadUrl(String(body.id), body.kind); return url ? json({ ok: true, url }) : json({ error: "That file is not available yet." }, 404); }
      case "preview-pdf": {
        const bytes = await wf.previewPdf(String(body.id));
        return bytes ? new Response(bytes, { headers: { "content-type": "application/pdf", "content-disposition": "inline; filename=preview.pdf", "cache-control": "no-store" } }) : json({ error: "Agreement not found." }, 404);
      }
      case "verify-pdf": return json(await wf.verifyPdf(Buffer.from(String(body.pdfBase64 || ""), "base64")));
      case "settings-get": return json({ ok: true, settings: await loadSettings(wf.store) });
      case "settings-save": {
        const { errors, value } = validateSettings(body.settings || {});
        if (errors.length) return json({ error: errors.join(" ") }, 400);
        await wf.store.saveSettings({ ...(await wf.store.getSettings()), ...value });
        return json({ ok: true, settings: await loadSettings(wf.store) });
      }
      case "sweep": return json({ ok: true, ...(await wf.sweep()) });
      default: return json({ error: "Unknown action." }, 404);
    }
  } catch (error) {
    console.error(`Milink Sign admin ${action} failed`, error);
    return json({ error: "Something went wrong. Nothing was changed unless the page says so." }, 500);
  }
}
