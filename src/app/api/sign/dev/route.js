import { getSignWorkflow } from "../../../../lib/sign/server.js";
import { json } from "../auth.js";

export const dynamic = "force-dynamic";

/** Local development only (SIGN_STORE=memory, never production): seeds a sample agreement and exposes the fake outbox for visual checks. */
export async function GET(request) {
  if (process.env.NODE_ENV === "production" || process.env.SIGN_STORE !== "memory") return new Response("Not found", { status: 404 });
  const wf = getSignWorkflow();
  const kind = new URL(request.url).searchParams.get("seed");
  if (kind) {
    const client = { client_legal_name: "Jane Doe", client_email: "jane@example.com", client_company: "Doe Bakery Inc.", project_name: "Doe Bakery Website", package: "professional", development_price: "699.00", features: "Contact form\nGoogle Maps", hosting_mode: "milink_hosting_domain", hosting_price: "100", payment_methods: ["etransfer"] };
    const partner = { partner_legal_name: "Sam Partner", partner_company: "Kinsamora Digital", partner_email: "sam@example.com", effective_date: "2026-12-09", payment_method: "etransfer" };
    const d = await wf.createDraft({ kind: kind === "partner" ? "partner_sales" : "client_website", inputs: kind === "partner" ? partner : client });
    await wf.send(d.agreement.id);
  }
  return json({ outbox: wf.outbox.map((m) => ({ to: m.to, subject: m.subject, text: m.text, attachments: m.attachments })) });
}
