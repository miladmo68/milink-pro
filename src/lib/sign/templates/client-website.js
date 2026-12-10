import { HOSTING_MODES, HOSTING_TIMINGS, computeQuote, formatCents, parseMoneyToCents } from "../money.js";

/** Payment methods the admin can offer on an agreement. */
export const PAYMENT_METHODS = {
  etransfer: "Interac e-Transfer",
  card: "Credit or debit card (secure checkout)",
  paypal: "PayPal",
  bank: "Bank transfer / wire",
  cash: "Cash (against a signed receipt)",
  payoneer: "Payoneer",
  other: "Other method agreed in writing",
};

export const FEES_PAYER = {
  payer: "The party sending the payment",
  client: "The Client",
  milink: "Milink",
};

/** Starting points only. Every value can be changed on the agreement before it is sent. */
export const PACKAGES = {
  essential: { label: "Essential: single-page website", priceCents: 39900, delivery: "Approximately two weeks", revisions: "1", pages: "1" },
  professional: { label: "Professional website (up to five pages)", priceCents: 69900, delivery: "Approximately two weeks", revisions: "1", pages: "Up to 5" },
  ecommerce: { label: "E-commerce website", priceCents: 0, delivery: "Approximately four weeks", revisions: "2", pages: "" },
  custom_dev: { label: "Custom website development", priceCents: 0, delivery: "Based on project complexity and agreed in the scope above", revisions: "2", pages: "" },
  redesign: { label: "Website redesign", priceCents: 0, delivery: "Based on project complexity and agreed in the scope above", revisions: "2", pages: "" },
  seo: { label: "SEO services", priceCents: 0, delivery: "As agreed in the scope above", revisions: "", pages: "" },
  maintenance: { label: "Website maintenance services", priceCents: 0, delivery: "Ongoing, as agreed in the scope above", revisions: "", pages: "" },
  custom: { label: "Custom service agreement", priceCents: 0, delivery: "As agreed in the scope above", revisions: "", pages: "" },
};

export const CLIENT_VARIABLES = [
  { key: "client_first", label: "First name", type: "text", group: "Client" },
  { key: "client_last", label: "Last name", type: "text", group: "Client" },
  { key: "client_legal_name", label: "Full legal name", type: "text", required: true, group: "Client", help: "The recipient can confirm or correct this before signing." },
  { key: "client_company", label: "Business or company name", type: "text", group: "Client" },
  { key: "client_email", label: "Email address", type: "email", required: true, group: "Client" },
  { key: "client_phone", label: "Phone (optional)", type: "text", group: "Client" },
  { key: "client_address", label: "Business address (optional)", type: "text", group: "Client" },
  { key: "client_rep_title", label: "Authorized representative title", type: "text", group: "Client" },
  { key: "project_name", label: "Project name", type: "text", required: true, group: "Project" },
  { key: "package", label: "Plan the client chose", type: "plan", options: Object.entries(PACKAGES).map(([value, p]) => ({ value, label: p.label, priceCents: p.priceCents })), required: true, group: "Project", help: "Picking a plan fills in its price under Price. You can still change the price for this client." },
  { key: "project_description", label: "Project description", type: "longtext", group: "Project" },
  { key: "pages", label: "Number of pages", type: "text", group: "Project" },
  { key: "features", label: "Required features (one per line)", type: "longtext", group: "Project" },
  { key: "design_requirements", label: "Design requirements", type: "longtext", group: "Project" },
  { key: "included_services", label: "Included services (one per line)", type: "longtext", group: "Project" },
  { key: "excluded_services", label: "Excluded services (one per line)", type: "longtext", group: "Project" },
  { key: "delivery_time", label: "Estimated delivery time", type: "text", group: "Project" },
  { key: "revisions", label: "Included revision rounds", type: "text", group: "Project" },
  { key: "notes", label: "Additional notes", type: "longtext", group: "Project" },
  { key: "conditions", label: "Project-specific conditions", type: "longtext", group: "Project" },
  { key: "development_price", label: "Website price (CAD)", type: "money", required: true, group: "Price", help: "Filled from the chosen plan. Change it if this client gets a different price." },
  { key: "additional_lines", label: "Additional services (one per line: Description | 120.00)", type: "longtext", group: "Price" },
  { key: "discount_type", label: "Discount", type: "select", options: [{ value: "none", label: "No discount" }, { value: "percent", label: "Percentage off (%)" }, { value: "amount", label: "Dollar amount off (CAD)" }], default: "none", group: "Price", help: "Applies to the website price and additional services. Hosting and domain are never discounted." },
  { key: "discount_percent", label: "Discount (%)", type: "number", group: "Price", showIf: { key: "discount_type", in: ["percent"] } },
  { key: "discount", label: "Discount amount (CAD)", type: "money", group: "Price", showIf: { key: "discount_type", in: ["amount"] } },
  { key: "tax_mode", label: "Sales tax", type: "select", options: [{ value: "none", label: "No sales tax (not registered yet)" }, { value: "on_hst", label: "Ontario HST 13%" }, { value: "other", label: "Other rate" }], default: "none", group: "Price", help: "Turn this on once Milink is registered for HST/GST. Tax is added on top of the price after any discount." },
  { key: "tax_percent", label: "Sales tax rate (%)", type: "number", group: "Price", showIf: { key: "tax_mode", in: ["other"] } },
  { key: "tax_number", label: "HST/GST registration number (optional)", type: "text", group: "Price", showIf: { key: "tax_mode", in: ["on_hst", "other"] }, help: "Printed under the price table when filled in." },
  { key: "initial_percent", label: "Initial deposit (%) of the work", type: "number", default: "50", group: "Price", help: "The final payment is the rest (100% minus this)." },
  { key: "deposit_nonrefundable", label: "Deposit is non-refundable if the client cancels", type: "checkbox", default: "yes", group: "Cancellation", help: "Adds the deposit and cancellation clause, shown to the client before signing, and asks the client to confirm it separately. Have a lawyer review this clause before relying on it." },
  { key: "payment_methods", label: "Payment methods offered", type: "multiselect", options: Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label })), default: ["etransfer"], required: true, group: "Payment" },
  { key: "payment_other", label: "Other payment method details", type: "text", group: "Payment" },
  { key: "fees_payer", label: "Who pays transfer / processing fees", type: "select", options: Object.entries(FEES_PAYER).map(([value, label]) => ({ value, label })), default: "payer", group: "Payment" },
  { key: "hosting_mode", label: "Hosting and domain", type: "select", options: Object.entries(HOSTING_MODES).map(([value, label]) => ({ value, label })), default: "milink_hosting_domain", required: true, group: "Hosting and domain" },
  { key: "hosting_price_style", label: "How to show the price", type: "select", options: [{ value: "combined", label: "One price for hosting and domain" }, { value: "separate", label: "Separate prices for hosting and domain" }], default: "combined", group: "Hosting and domain", showIf: [{ key: "hosting_mode", in: ["milink_hosting_domain", "custom"] }] },
  { key: "hosting_price", label: "First-year price (CAD)", type: "money", default: "100.00", group: "Hosting and domain", help: "Default comes from Agreements > Settings. Change it for this customer if needed.", showIf: [{ key: "hosting_mode", notIn: ["client_own"] }, { key: "hosting_price_style", notIn: ["separate"] }] },
  { key: "hosting_part", label: "Hosting, first year (CAD)", type: "money", default: "70.00", group: "Hosting and domain", showIf: [{ key: "hosting_mode", in: ["milink_hosting_domain", "custom"] }, { key: "hosting_price_style", in: ["separate"] }] },
  { key: "domain_part", label: "Domain, first year (CAD)", type: "money", default: "30.00", group: "Hosting and domain", showIf: [{ key: "hosting_mode", in: ["milink_hosting_domain", "custom"] }, { key: "hosting_price_style", in: ["separate"] }] },
  { key: "hosting_timing", label: "When the first-year fee is charged", type: "select", options: Object.entries(HOSTING_TIMINGS).map(([value, label]) => ({ value, label })), default: "initial", group: "Hosting and domain" },
  { key: "renewal_price", label: "Estimated yearly renewal from year 2 (CAD)", type: "money", default: "100.00", group: "Hosting and domain" },
  { key: "hosting_notes", label: "Hosting and domain notes (optional)", type: "longtext", group: "Hosting and domain" },
  { key: "effective_date", label: "Effective date (optional)", type: "date", group: "Agreement", help: "Leave empty to use the date of the last signature." },
];

export function parseLines(text) {
  return String(text || "").split(/\r?\n/).map((line) => line.replace(/^[-*•]\s*/, "").trim()).filter(Boolean);
}

export function parseAdditionalLines(text) {
  return parseLines(text).map((line) => {
    const [label, amount] = line.split("|").map((part) => part.trim());
    return { label: label || "", cents: parseMoneyToCents(amount) ?? 0, raw: line };
  });
}

const longDate = (iso) => {
  if (!iso) return "";
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
};

/** Turns raw form input into the variables the template uses, plus the price breakdown. */
/** The non-refundable deposit wording, shown in the agreement and again on the signing page. */
export const depositClause = (pct = 50) => `The initial ${pct}% deposit reserves development capacity and covers project preparation, planning, resource allocation and the start of work. If the Client voluntarily cancels the project or decides not to proceed after paying the initial deposit, the deposit is non-refundable to the extent permitted by applicable law. This does not limit any mandatory statutory cancellation or refund rights, or remedies arising from Milink's material breach.`;

export function deriveClientVars(inputs = {}, { business = {} } = {}) {
  const errors = [];
  const pkg = PACKAGES[inputs.package] || PACKAGES.custom;
  const dev = parseMoneyToCents(inputs.development_price || "0");
  if (dev === null) errors.push("Website price is not a valid amount.");
  const hostingMode = inputs.hosting_mode || "milink_hosting_domain";
  const splitHosting = (hostingMode === "milink_hosting_domain" || hostingMode === "custom") && inputs.hosting_price_style === "separate";
  const hostingPart = splitHosting ? parseMoneyToCents(inputs.hosting_part ?? "0") : 0;
  const domainPart = splitHosting ? parseMoneyToCents(inputs.domain_part ?? "0") : 0;
  if (hostingPart === null || domainPart === null) errors.push("Hosting and domain prices must be valid amounts.");
  const hostingCents = hostingMode === "client_own" ? 0 : splitHosting ? (hostingPart ?? 0) + (domainPart ?? 0) : parseMoneyToCents(inputs.hosting_price ?? "100") ?? null;
  if (hostingCents === null) errors.push("Hosting and domain price is not a valid amount.");
  // Discount: none, a percentage of the work, or a fixed dollar amount (older drafts with only an amount count as "amount").
  const discountType = inputs.discount_type || (parseMoneyToCents(inputs.discount || "0") ? "amount" : "none");
  const discountPct = Number(String(inputs.discount_percent ?? "0").replace(",", "."));
  if (discountType === "percent" && (!Number.isFinite(discountPct) || discountPct <= 0 || discountPct > 100)) errors.push("Discount percentage must be between 0 and 100.");
  let discount = discountType === "amount" ? parseMoneyToCents(inputs.discount || "0") : 0;
  if (discount === null) errors.push("Discount is not a valid amount.");
  const renewal = parseMoneyToCents(inputs.renewal_price || inputs.hosting_price || "0") ?? 0;
  // Sales tax: off, Ontario HST 13%, or another rate (older drafts with only a rate count as "other").
  const taxMode = inputs.tax_mode || (Number(inputs.tax_percent) > 0 ? "other" : "none");
  const taxPercent = taxMode === "on_hst" ? 13 : taxMode === "other" ? Number(String(inputs.tax_percent ?? "0").replace(",", ".")) : 0;
  if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 30) errors.push("Sales tax must be between 0 and 30 percent.");
  const initialPercent = Number(String(inputs.initial_percent ?? "50").replace(",", "."));
  if (!Number.isFinite(initialPercent) || initialPercent < 0 || initialPercent > 100) errors.push("Initial payment must be between 0 and 100 percent.");
  const extras = parseAdditionalLines(inputs.additional_lines);
  for (const line of extras) if (line.raw && (!line.label || !(line.cents > 0))) errors.push(`Additional service "${line.raw}" needs a description and an amount (Description | 120.00).`);

  if (discountType === "percent" && Number.isFinite(discountPct) && discountPct > 0) {
    const work = (dev ?? 0) + extras.reduce((sum, line) => sum + (line.cents > 0 ? line.cents : 0), 0);
    discount = Math.round((work * Math.min(discountPct, 100)) / 100);
  }
  const quote = computeQuote({
    developmentCents: dev ?? 0,
    additionalLines: extras,
    discountCents: discount ?? 0,
    hostingMode,
    hostingCents: hostingCents ?? 0,
    hostingTiming: inputs.hosting_timing || "initial",
    initialPercentBps: Math.round((Number.isFinite(initialPercent) ? initialPercent : 50) * 100),
    taxBps: Math.round((Number.isFinite(taxPercent) ? taxPercent : 0) * 100),
  });

  const name = String(inputs.client_legal_name || `${inputs.client_first || ""} ${inputs.client_last || ""}`).trim();
  const company = String(inputs.client_company || "").trim();
  const methods = [].concat(inputs.payment_methods || []).filter((m) => PAYMENT_METHODS[m]);
  const methodLabels = methods.map((m) => (m === "other" && inputs.payment_other ? `Other: ${inputs.payment_other}` : PAYMENT_METHODS[m]));
  const payer = inputs.fees_payer || "payer";
  const cardPercent = business.cardExtraPercent || 0;
  const initialPct = quote.initialPercentBps / 100;
  const finalPct = 100 - initialPct;
  const label = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ""));

  const vars = {
    business_name: business.name || "Milink Digital Agency",
    business_url: business.url || "https://milink.ca",
    business_email: business.email || "info@milink.ca",
    client_name: name,
    client_party: company ? `${name}, representing ${company}${inputs.client_rep_title ? ` (${inputs.client_rep_title})` : ""}` : name,
    client_company: company,
    client_email: String(inputs.client_email || "").trim(),
    client_phone: String(inputs.client_phone || "").trim(),
    client_address: String(inputs.client_address || "").trim(),
    project_name: String(inputs.project_name || "").trim(),
    package_label: pkg.label,
    project_description: String(inputs.project_description || "").trim(),
    pages: String(inputs.pages || pkg.pages || "").trim(),
    features: parseLines(inputs.features),
    design_requirements: String(inputs.design_requirements || "").trim(),
    included_services: parseLines(inputs.included_services),
    excluded_services: parseLines(inputs.excluded_services),
    delivery_time: String(inputs.delivery_time || pkg.delivery || "").trim(),
    revisions: String(inputs.revisions || pkg.revisions || "").trim(),
    notes: String(inputs.notes || "").trim(),
    conditions: String(inputs.conditions || "").trim(),
    effective_text: inputs.effective_date ? `takes effect on ${longDate(inputs.effective_date)}` : "takes effect on the date of the last signature below",
    initial_pct: label(initialPct),
    final_pct: label(finalPct),
    initial_amount: formatCents(quote.initialPaymentCents),
    final_amount: formatCents(quote.finalPaymentCents),
    total_amount: formatCents(quote.totalCents),
    hosting_amount: splitHosting ? `${formatCents(quote.hostingCents)} (hosting ${formatCents(hostingPart ?? 0, { currency: false })} and domain ${formatCents(domainPart ?? 0, { currency: false })})` : formatCents(quote.hostingCents),
    hosting_split: splitHosting,
    hosting_part_cents: hostingPart ?? 0,
    domain_part_cents: domainPart ?? 0,
    renewal_amount: formatCents(renewal),
    hosting_notes: String(inputs.hosting_notes || "").trim(),
    hosting_timing_text: { initial: "with the initial payment", final: "with the final payment", separate: "on a separate invoice" }[quote.hostingTiming] || "with the initial payment",
    payment_methods_text: methodLabels.join("; "),
    fees_text: {
      payer: "Any transfer, processing, intermediary-bank or currency-conversion fee charged for sending a payment is paid by the party sending that payment, so that the receiving party receives the full invoiced amount.",
      client: "Any transfer, processing, intermediary-bank or currency-conversion fee charged for sending a payment is paid by the Client, so that Milink receives the full invoiced amount.",
      milink: "Transfer fees on the Client's payments are absorbed by Milink; the Client pays the invoiced amount only.",
    }[payer],
    card_note: methods.includes("card") && cardPercent ? `Payments made by card through the Milink client portal include a ${cardPercent}% card-processing surcharge on top of the invoiced amount, shown before payment. Paying by Interac e-Transfer, where offered, pays the invoiced amount only.` : "",
    hosting_included: hostingMode !== "client_own",
    hosting_milink_full: hostingMode === "milink_hosting_domain" || hostingMode === "custom",
    hosting_only: hostingMode === "hosting_only",
    domain_only: hostingMode === "domain_only",
    hosting_client_own: hostingMode === "client_own",
    has_additional: quote.additionalLines.length > 0,
    has_features: parseLines(inputs.features).length > 0,
    has_included: parseLines(inputs.included_services).length > 0,
    has_excluded: parseLines(inputs.excluded_services).length > 0,
    has_design: Boolean(inputs.design_requirements),
    has_notes: Boolean(inputs.notes),
    has_conditions: Boolean(inputs.conditions),
    has_description: Boolean(inputs.project_description),
    has_card_note: Boolean(methods.includes("card") && cardPercent),
    has_hosting_notes: Boolean(inputs.hosting_notes),
    has_domain_service: hostingMode === "milink_hosting_domain" || hostingMode === "domain_only" || hostingMode === "custom",
    has_company: Boolean(company),
    has_phone: Boolean(inputs.client_phone),
    has_address: Boolean(inputs.client_address),
    has_pages: Boolean(inputs.pages || pkg.pages),
    has_revisions: Boolean(inputs.revisions || pkg.revisions),
    quote,
    deposit_nonrefundable: (inputs.deposit_nonrefundable ?? "yes") === "yes" || inputs.deposit_nonrefundable === true,
    deposit_clause: depositClause(Math.round((Number.isFinite(initialPercent) ? initialPercent : 50))),
    discount_label: discountType === "percent" && discountPct > 0 ? `Discount (${String(discountPct)}%)` : "Discount",
    tax_label: taxMode === "on_hst" ? "Ontario HST (13%)" : `Sales tax (${String(taxPercent)}%)`,
    tax_number: taxMode !== "none" ? String(inputs.tax_number || "").trim() : "",
  };
  const timing = vars.hosting_timing_text;
  vars.hosting_glance = { milink_hosting_domain: `First year included, ${formatCents(quote.hostingCents)} (${timing})`, custom: `First year included, ${formatCents(quote.hostingCents)} (${timing})`, hosting_only: `Hosting, first year included, ${formatCents(quote.hostingCents)}; domain not included`, domain_only: `Domain, first year included, ${formatCents(quote.hostingCents)}; hosting not included`, client_own: "Provided and paid by the Client" }[hostingMode] || "";
  vars.renewal_glance = hostingMode === "client_own" ? "Client renews their own hosting and domain" : `Not included. Estimated ${formatCents(renewal)} per year, paid by the Client`;
  vars.features_ul = vars.features;
  return { vars, quote, errors };
}

const money = (cents) => formatCents(cents);

/** Blocks that depend on numbers: the fee summary and the payment schedule. */
export const clientComputed = {
  fee_table(vars) {
    const q = vars.quote;
    const rows = [[vars.package_label || "Website development", money(q.developmentCents)]];
    q.additionalLines.forEach((line) => rows.push([`Additional service: ${line.label}`, money(line.cents)]));
    if (q.discountCents) rows.push([vars.discount_label || "Discount", `-${money(q.discountCents)}`]);
    rows.push(["Development subtotal", money(q.workSubtotalCents)]);
    if (vars.hosting_split) {
      rows.push(["Hosting, first year (separate from development; renews yearly)", money(vars.hosting_part_cents)]);
      rows.push(["Domain registration, first year (renews yearly)", money(vars.domain_part_cents)]);
    } else if (vars.hosting_included) rows.push([`Hosting and domain, first year (separate from development; renews yearly)`, money(q.hostingCents)]);
    else rows.push(["Hosting and domain", "Not included: provided by the Client"]);
    rows.push([q.taxBps ? vars.tax_label : "Sales tax", q.taxBps ? money(q.taxCents) : "None applied to this quote"]);
    rows.push(["**Total contract value**", `**${money(q.totalCents)}**`]);
    return { t: "table", head: ["Item", "Amount (CAD)"], rows, widths: [0.72, 0.28] };
  },
  payment_schedule(vars) {
    const q = vars.quote;
    const rows = [
      [`Initial payment (${vars.initial_pct}% of development${vars.hosting_included && q.hostingTiming === "initial" ? " plus first-year hosting and domain" : ""})`, "Due before project work begins", money(q.initialPaymentCents)],
      [`Final payment (${vars.final_pct}% of development${vars.hosting_included && q.hostingTiming === "final" ? " plus first-year hosting and domain" : ""})`, "Due when the project is complete, before final delivery or handover", money(q.finalPaymentCents)],
    ];
    if (q.separateInvoiceCents) rows.push(["First-year hosting and domain (separate invoice)", "As invoiced", money(q.separateInvoiceCents)]);
    return { t: "table", head: ["Payment", "When", "Amount (CAD)"], rows, widths: [0.46, 0.34, 0.2] };
  },
};

export const clientTemplateBody = {
  version: "client-2026-12-10b",
  kind: "client_website",
  title: "Website Design & Development Agreement",
  subtitle: "{{project_name}} | Prepared for {{client_name}}",
  variables: CLIENT_VARIABLES,
  sections: [
    {
      id: "parties",
      title: "Agreement and parties",
      blocks: [
        { t: "p", text: "This agreement is between **{{business_name}}** (\"Milink\"), acting through its Authorized Representative, and **{{client_party}}** (the \"Client\"). It {{effective_text}}. Each person signing confirms they have authority to bind the party they represent." },
        { t: "kv", rows: [{ k: "Client", v: "{{client_name}}" }, { k: "Company", v: "{{client_company}}", if: "has_company" }, { k: "Email", v: "{{client_email}}" }, { k: "Phone", v: "{{client_phone}}", if: "has_phone" }, { k: "Address", v: "{{client_address}}", if: "has_address" }] },
      ],
    },
    {
      id: "glance",
      title: "Key terms at a glance",
      blocks: [
        { t: "kv", rows: [
          { k: "Project", v: "{{project_name}} ({{package_label}})" },
          { k: "Total price", v: "{{total_amount}}" },
          { k: "Initial payment", v: "{{initial_amount}}, due before work begins" },
          { k: "Final payment", v: "{{final_amount}}, due before final delivery or handover" },
          { k: "Hosting and domain", v: "{{hosting_glance}}" },
          { k: "From year 2", v: "{{renewal_glance}}" },
          { k: "Estimated delivery", v: "{{delivery_time}}" },
        ] },
        { t: "note", text: "This summary repeats the sections below. If they ever differ, the sections below apply." },
      ],
    },
    {
      id: "scope",
      title: "Scope and deliverables",
      blocks: [
        { t: "p", text: "Milink will design and build the project below (the \"Project\") for the selected package, **{{package_label}}**, using the Client's approved content and materials." },
        { t: "p", text: "**Description:** {{project_description}}", if: "has_description" },
        { t: "p", text: "**Pages:** {{pages}}", if: "has_pages" },
        { t: "p", text: "**Features:**", if: "has_features" },
        { t: "computed", id: "features_list" },
        { t: "p", text: "**Design requirements:** {{design_requirements}}", if: "has_design" },
        { t: "p", text: "**Also included:**", if: "has_included" },
        { t: "computed", id: "included_list" },
        { t: "p", text: "**Notes:** {{notes}}", if: "has_notes" },
        { t: "p", text: "**Project-specific conditions:** {{conditions}}", if: "has_conditions" },
        { t: "p", text: "The scope above, together with anything Milink and the Client confirm in writing (including by email), is the complete scope. Anything not described here is out of scope and is quoted separately before it starts." },
      ],
    },
    {
      id: "price",
      title: "Price and taxes",
      blocks: [
        { t: "p", text: "All amounts are in Canadian dollars (CAD). Hosting and domain are listed separately because they are not part of the development price." },
        { t: "computed", id: "fee_table" },
        { t: "p", text: "HST/GST registration number: **{{tax_number}}**", if: "tax_number" },
      ],
    },
    {
      id: "payment",
      title: "Payment",
      blocks: [
        { t: "p", text: "Development is paid in two parts: **{{initial_pct}}% before work begins** and **{{final_pct}}% when the Project is complete, before final delivery or handover**. Work starts after the initial payment is received." },
        { t: "computed", id: "payment_schedule" },
        { t: "p", text: "Invoices are due within 7 days of the invoice date unless the invoice states another date. Milink may pause work, and hold final delivery, while a payment is overdue." },
        { t: "p", text: "**Accepted methods:** {{payment_methods_text}}. Milink sends payment instructions with each invoice. {{fees_text}}" },
        { t: "p", text: "{{card_note}}", if: "has_card_note" },
      ],
    },
    {
      id: "hosting",
      title: "Hosting and domain: first year",
      blocks: [
        { t: "p", text: "Hosting and domain registration are separate from the development price. **The first year of hosting and domain is included in this agreement for {{hosting_amount}}**, charged {{hosting_timing_text}}, and covers the first 12 months from the day the website goes live (for the domain, from registration).", if: "hosting_milink_full" },
        { t: "p", text: "**The first year of hosting is included in this agreement for {{hosting_amount}}**, charged {{hosting_timing_text}}, and covers the first 12 months from the day the website goes live. The domain name is not included and stays the Client's responsibility.", if: "hosting_only" },
        { t: "p", text: "**Registration of the domain name for the first year is included in this agreement for {{hosting_amount}}**, charged {{hosting_timing_text}}. Hosting is not included and stays the Client's responsibility.", if: "domain_only" },
        { t: "p", text: "The Client provides and pays for their own hosting and domain. Milink will publish the website on the hosting the Client provides, using the access details the Client supplies. Milink charges no hosting or domain fees under this agreement.", if: "hosting_client_own" },
        { t: "p", text: "**The domain name is registered in the Client's name. The Client owns it;** Milink only manages it for the Client. When the Client asks, and once all amounts due are paid, Milink will transfer the domain and hand over the website files and hosting access.", if: "has_domain_service" },
        { t: "p", text: "{{hosting_notes}}", if: "has_hosting_notes" },
      ],
    },
    {
      id: "renewals",
      title: "Hosting and domain renewals: from year 2",
      blocks: [
        { t: "p", text: "**The first-year fee covers year one only. From the second year onward, hosting and domain renewals are NOT included in the website price.** The estimated yearly renewal is **{{renewal_amount}}** per year before applicable taxes. The actual amount can change with the domain extension and hosting needs, and Milink confirms it before each renewal.", if: "hosting_included" },
        { t: "p", text: "Milink sends a renewal notice and invoice to the Client's email **at least 30 days before** each renewal date. The Client pays it on time, or moves the website and domain to an account of their own before that date (Milink helps on request). If a renewal is not paid, the website may go offline and the domain may expire and be lost. Milink is not responsible for downtime or loss caused by a renewal that was not paid after the notice was sent.", if: "hosting_included" },
        { t: "p", text: "The Client provides their own hosting and domain and is responsible for renewing them. Milink has no renewal duties for them.", if: "hosting_client_own" },
      ],
    },
    {
      id: "delivery",
      title: "Timeline",
      blocks: [
        { t: "p", text: "Estimated delivery: **{{delivery_time}}**. The estimate starts only after the initial payment is received **and** the Client has provided the content and materials needed to begin. It is an estimate, not a guaranteed date." },
      ],
    },
    {
      id: "client_duties",
      title: "Client responsibilities and delays",
      flag: "Draft provision: please review. The response times (7 business days, 30 days) are suggestions, not an approved Milink policy.",
      blocks: [
        { t: "p", text: "The Client provides text, images, logos, account access and other materials in a usable format, and confirms they have the right to use them. The Client is responsible for the content on their website, including any legal notices it needs (such as a privacy policy)." },
        { t: "p", text: "The Client gives feedback and approvals within 7 business days of each request. If materials or feedback are late, the delivery estimate moves by the same time. If there is no response for 30 days, Milink may pause the Project and restart it when the Client is ready; any payment already due stays due." },
      ],
    },
    {
      id: "revisions",
      title: "Revisions and changes",
      blocks: [
        { t: "p", text: "This agreement includes **{{revisions}}** round(s) of revisions to the agreed scope. A round is one consolidated set of changes, sent together.", if: "has_revisions" },
        { t: "p", text: "Revision rounds are as agreed in the scope above. A round is one consolidated set of changes, sent together.", ifNot: "has_revisions" },
        { t: "p", text: "Extra rounds, and changes to the approved scope, are quoted separately and start only after the Client approves the quote in writing." },
        { t: "p", text: "**Not included:**", if: "has_excluded" },
        { t: "computed", id: "excluded_list" },
      ],
    },
    {
      id: "handover",
      title: "Approval, handover and ownership",
      flag: "Draft provision: please review. Ownership and licensing terms are not taken from any approved Milink policy.",
      blocks: [
        { t: "p", text: "When the Project is complete, Milink asks the Client to review and approve it. After the final payment is received, Milink hands over the finished website and the access details agreed in this agreement." },
        { t: "p", text: "**When the Client has paid in full, the Client owns the final website design and the content the Client supplied.** Until then Milink keeps ownership and may withhold handover. Milink keeps its own tools, code libraries and general know-how, and may reuse generic components that are not specific to the Client. Third-party items (stock images, fonts, plugins, themes) stay under their own licences, and the Client pays any licence fees that apply. Unless the Client objects in writing, Milink may show the finished website in its portfolio." },
      ],
    },
    {
      id: "support",
      title: "After launch",
      flag: "Draft provision: please review. The 14-day correction period is a suggestion, not an approved Milink policy.",
      blocks: [
        { t: "p", text: "Milink corrects errors in the delivered work that the Client reports within 14 days after launch, at no extra charge. New changes, ongoing maintenance, content updates, SEO work and support are not included unless listed in the scope; they can be provided under a separate written agreement or quote. Milink does not guarantee search rankings, website traffic, enquiries or sales, or the uptime of third-party services." },
      ],
    },
    {
      id: "privacy",
      title: "Confidentiality and privacy",
      blocks: [
        { t: "p", text: "Each party keeps the other's non-public business information confidential and uses it only for this Project. Milink collects and uses personal information only for this Project and the administration of this agreement, and protects it with reasonable safeguards." },
      ],
    },
    {
      id: "deposit",
      title: "Deposit and cancellation",
      if: "deposit_nonrefundable",
      flag: "Review before relying on it: non-refundable deposit wording supplied by the owner. Have an Ontario lawyer confirm it.",
      blocks: [
        { t: "p", text: "{{deposit_clause}}" },
        { t: "p", text: "If Milink cancels, or cannot deliver the agreed work, Milink refunds the part of the payments received that is not covered by work completed. Domain and third-party fees already paid on the Client's behalf are not refundable." },
      ],
    },
    {
      id: "cancellation",
      title: "Cancellation and refunds",
      ifNot: "deposit_nonrefundable",
      flag: "Draft provision: please review. Cancellation and refund terms are not taken from any approved Milink policy.",
      blocks: [
        { t: "p", text: "Either party may cancel this agreement by written notice. If the Client cancels, the Client pays for work completed up to the date of cancellation. If Milink cancels, or cannot deliver the agreed work, Milink refunds the part of the payments received that is not covered by work completed. Domain and third-party fees already paid on the Client's behalf are not refundable." },
      ],
    },
    {
      id: "liability",
      title: "Limitation of liability",
      flag: "Draft provision: please review. Limits on liability should be checked by a qualified professional.",
      blocks: [
        { t: "p", text: "To the extent permitted by law, Milink's total liability under this agreement is limited to the amount the Client has paid Milink under it, and neither party is liable for indirect or consequential loss such as lost profits. Nothing in this agreement limits a liability that cannot legally be limited." },
      ],
    },
    {
      id: "law",
      title: "Disputes, governing law and the whole agreement",
      flag: "Draft provision: please review.",
      blocks: [
        { t: "p", text: "The parties first try to resolve any dispute in good faith by written discussion. This agreement is governed by the laws of Ontario and the federal laws of Canada that apply there, and the courts of Ontario are the agreed forum, subject to any law that cannot be waived. This is the entire agreement about the Project and replaces earlier discussions; changes need the written agreement of both parties. If any part is found unenforceable, the rest continues." },
      ],
    },
    {
      id: "consent",
      title: "Electronic signature consent",
      blocks: [
        { t: "p", text: "By signing, each party confirms they have read and understood this agreement, including the price, the payment schedule and the hosting and domain terms. Both parties agree to sign electronically and to keep a signed PDF copy. An electronic signature has the same effect as a handwritten one, and the signed copies together form one agreement." },
      ],
    },
  ],
};

// Lists are resolved here so a single variable can expand to many bullets.
clientComputed.features_list = (vars) => ({ t: "ul", items: vars.features });
clientComputed.included_list = (vars) => ({ t: "ul", items: vars.included_services });
clientComputed.excluded_list = (vars) => ({ t: "ul", items: vars.excluded_services });
