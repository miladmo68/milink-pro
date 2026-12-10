import { renderEmailTemplate, renderPlainText } from "../transactionalEmail.js";

const fmtDate = (value) => (value ? new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeZone: "America/Toronto" }).format(new Date(value)) : "");
const SIGN_OFF = "Milink Digital Agency\ninfo@milink.ca\nhttps://milink.ca";

/** Every email Milink Sign sends. Subjects and copy live here so they stay consistent and easy to edit. */
export const EMAIL_KINDS = ["invitation", "otp", "reminder", "recipient_signed", "milink_signature_required", "completed", "declined", "expired", "cancelled"];

export function buildEmail(kind, d) {
  const meta = [["Agreement", d.title], ["Reference", d.reference]];
  let spec;
  switch (kind) {
    case "invitation":
      spec = {
        subject: "Signature Required — Your Milink Agreement",
        heading: "Your agreement is ready to sign",
        copy: `Hello${d.recipientName ? ` ${d.recipientName}` : ""},\n\nMilink Digital Agency has prepared an agreement for your review and electronic signature.\n\nPlease use the secure link below to review and sign your agreement. You will confirm your email address with a one-time code first. Once all required signatures are completed, you will receive a copy of the finalized agreement.`,
        buttonLabel: "Review & Sign Agreement",
        href: d.link,
        metadata: [...meta, ["Link valid until", fmtDate(d.expiresAt)]],
      };
      break;
    case "otp":
      spec = {
        subject: `Your Milink verification code: ${d.code}`,
        heading: "Confirm your email address",
        copy: "Enter this code on the signing page to open your agreement. It expires in 10 minutes. If you did not ask for it, you can ignore this email; nobody can open the agreement without it.",
        code: d.code,
        buttonLabel: "Open signing page",
        href: d.link,
        metadata: meta,
      };
      break;
    case "reminder":
      spec = {
        subject: "Reminder: Signature Required — Your Milink Agreement",
        heading: "Your agreement is still waiting for your signature",
        copy: `Hello${d.recipientName ? ` ${d.recipientName}` : ""},\n\nThis is a friendly reminder that your agreement with Milink Digital Agency has not been signed yet. Use the secure link below to review and sign it. If you have questions, just reply to this email.`,
        buttonLabel: "Review & Sign Agreement",
        href: d.link,
        metadata: [...meta, ["Link valid until", fmtDate(d.expiresAt)]],
      };
      break;
    case "recipient_signed":
      spec = {
        subject: "You signed your Milink agreement",
        heading: "Thank you, your signature is recorded",
        copy: "Your signature has been received. Milink will review and countersign the agreement. You will receive the fully signed copy by email as soon as both signatures are complete.",
        buttonLabel: "Visit milink.ca",
        href: d.siteUrl,
        metadata: meta,
      };
      break;
    case "milink_signature_required":
      spec = {
        subject: `Milink signature required: ${d.reference}`,
        heading: `${d.recipientName || "The recipient"} has signed`,
        copy: `${d.recipientName || "The recipient"} signed the agreement. It now needs the Milink countersignature. Open the agreement in the admin portal to review and sign.`,
        buttonLabel: "Review and countersign",
        href: d.adminUrl,
        metadata: [...meta, ["Recipient", d.recipientName], ["Email", d.recipientEmail]],
      };
      break;
    case "completed":
      spec = {
        subject: `Completed: your signed Milink agreement (${d.reference})`,
        heading: "Your agreement is fully signed",
        copy: "Both parties have signed. The signed agreement, with both signatures, is attached as a PDF. Please keep it for your records.",
        buttonLabel: d.href ? "Open your agreement" : "Visit milink.ca",
        href: d.href || d.siteUrl,
        metadata: [...meta, ["Completed", fmtDate(d.completedAt)]],
      };
      break;
    case "declined":
      spec = {
        subject: `Agreement declined: ${d.reference}`,
        heading: `${d.recipientName || "The recipient"} declined to sign`,
        copy: `The recipient declined the agreement${d.reason ? ` and wrote: ${d.reason}` : "."}`,
        buttonLabel: "Open in admin portal",
        href: d.adminUrl,
        metadata: [...meta, ["Recipient", d.recipientName]],
      };
      break;
    case "expired":
      spec = {
        subject: `Signing link expired: ${d.reference}`,
        heading: "The signing link has expired",
        copy: "The signing link for this agreement expired before it was completed. Please contact Milink if you still want to proceed and a new link will be sent.",
        buttonLabel: "Visit milink.ca",
        href: d.siteUrl,
        metadata: meta,
      };
      break;
    case "cancelled":
      spec = {
        subject: `Agreement cancelled: ${d.reference}`,
        heading: "This agreement was cancelled",
        copy: "Milink Digital Agency has cancelled this agreement. The signing link no longer works. If you think this is a mistake, please reply to this email.",
        buttonLabel: "Visit milink.ca",
        href: d.siteUrl,
        metadata: meta,
      };
      break;
    default:
      throw new Error(`Unknown email kind: ${kind}`);
  }
  const html = renderEmailTemplate({ ...spec, eyebrow: "Milink Sign", align: "center" });
  const text = `${spec.code ? `Your verification code is ${spec.code}.\n\n` : ""}${renderPlainText(spec)}\n\n${SIGN_OFF}`;
  return { subject: spec.subject, html: html.replace(/\n/g, "\n"), text };
}
