import { formatCents, percentOfCents } from "../money.js";
import { parseLines } from "./client-website.js";

export const PARTNER_PAYMENT_METHODS = {
  payoneer: "Payoneer Payment Request",
  etransfer: "Interac e-Transfer",
  paypal: "PayPal",
  bank: "Bank transfer / wire",
  cash: "Cash (against a signed receipt)",
  other: "Other method agreed in writing",
};

export const PARTNER_FEES_PAYER = {
  partner: "Partner pays transfer and conversion fees",
  shared: "Fees are shared equally",
  milink: "Milink pays transfer fees",
};

/** Services an admin can allow a partner to deliver alongside sales (optional clause). */
export const SERVICE_OPTIONS = ["SEO", "AEO", "GEO", "UI/UX Design", "Web Development", "WordPress Development", "E-commerce Development", "Digital Marketing", "Content Creation"];

export const COMMISSION_PRESETS = {
  standard: { label: "Standard: 15% for clients 1-3, then 20% from client 4", tiers: [{ from: 1, to: 3, bps: 1500 }, { from: 4, to: null, bps: 2000 }] },
  flat_15: { label: "Flat 15%", tiers: [{ from: 1, to: null, bps: 1500 }] },
};

/** Optional higher rates, each ticked separately per agreement. Neither is mentioned in the contract unless ticked. */
export const TIER_25 = { from: 7, bps: 2500 };
export const TOP_TIER = { from: 11, bps: 3000 };

/**
 * Builds the tiers for a preset. `tier25` caps the open-ended last tier and adds 25% from client 7;
 * `topTier` caps the last tier at client 10 and adds 30% from client 11. They work independently.
 */
export function tiersFor(preset = "standard", topTier = false, tier25 = false) {
  const base = (COMMISSION_PRESETS[preset] || COMMISSION_PRESETS.standard).tiers.map((t) => ({ ...t }));
  if (preset === "flat_15") return base;
  for (const [on, step] of [[tier25, TIER_25], [topTier, TOP_TIER]]) {
    if (!on) continue;
    const last = base[base.length - 1];
    if (last.from >= step.from) continue;
    last.to = step.from - 1;
    base.push({ from: step.from, to: null, bps: step.bps });
  }
  return base;
}

export const PARTNER_VARIABLES = [
  { key: "partner_legal_name", label: "Authorized representative (full legal name)", type: "text", required: true, group: "Partner" },
  { key: "partner_company", label: "Partner's company name", type: "text", group: "Partner" },
  { key: "partner_email", label: "Verified signing email", type: "email", required: true, group: "Partner" },
  { key: "partner_rep_title", label: "Representative title", type: "text", default: "Authorized representative", group: "Partner" },
  { key: "effective_date", label: "Effective date", type: "date", required: true, group: "Term" },
  { key: "trial_months", label: "Trial period (months)", type: "number", default: "3", group: "Term" },
  { key: "commission_preset", label: "Commission preset", type: "select", options: [...Object.entries(COMMISSION_PRESETS).map(([value, p]) => ({ value, label: p.label })), { value: "custom", label: "Custom tiers (edit below)" }], default: "standard", group: "Commission" },
  { key: "tier_25", label: "Add the 25% rate (from client 7) for this partner", type: "checkbox", default: "no", group: "Commission", help: "Off by default. When ticked, 25% applies from client 7. The partner only sees the rates that apply to them; nothing is said about rates you did not tick." },
  { key: "top_tier", label: "Add the 30% rate (from client 11) for this partner", type: "checkbox", default: "no", group: "Commission", help: "Off by default. When ticked, 30% applies from client 11. Works with or without the 25% rate." },
  { key: "tiers", label: "Commission tiers (used only with Custom tiers)", type: "tiers", group: "Commission" },
  { key: "commission_basis", label: "Commission is calculated on", type: "select", options: [{ value: "net_profit", label: "Net project profit (after direct project costs)" }, { value: "contract_value", label: "Cleared client payments (excluding taxes)" }], default: "net_profit", group: "Commission" },
  { key: "payment_method", label: "Commission payment method", type: "select", options: Object.entries(PARTNER_PAYMENT_METHODS).map(([value, label]) => ({ value, label })), default: "payoneer", required: true, group: "Payment" },
  { key: "payment_method_other", label: "Other payment method details", type: "text", group: "Payment" },
  { key: "payment_days", label: "Days to pay after conditions are met", type: "number", default: "15", group: "Payment" },
  { key: "fees_payer", label: "Who pays transfer / currency fees", type: "select", options: Object.entries(PARTNER_FEES_PAYER).map(([value, label]) => ({ value, label })), default: "partner", group: "Payment" },
  { key: "lead_response_days", label: "Business days Milink aims to confirm a lead within", type: "number", default: "1", group: "Leads" },
  { key: "notice_days", label: "Termination notice (calendar days)", type: "number", default: "7", group: "Termination" },
  { key: "tail_days", label: "Post-termination lead protection (calendar days)", type: "number", default: "14", group: "Termination", help: "Registered and approved leads that become clients within this many days after the agreement ends still earn commission." },
  { key: "services_enabled", label: "Enable additional service collaboration", type: "checkbox", default: "no", group: "Additional services", help: "Off by default. When on, the agreement adds a clause that the Partner may also provide the services you pick, under a separate written agreement." },
  { key: "services", label: "Services the Partner may provide", type: "multiselect", options: SERVICE_OPTIONS.map((label) => ({ value: label, label })), default: [], group: "Additional services", showIf: [{ key: "services_enabled", in: ["yes", "true"] }] },
  { key: "services_custom", label: "Other / custom services (one per line)", type: "longtext", group: "Additional services", showIf: [{ key: "services_enabled", in: ["yes", "true"] }] },
  { key: "returning_clients", label: "Returning clients can qualify for commission on new projects", type: "select", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], default: "yes", group: "Commission" },
  { key: "extra_sales", label: "Extra sales responsibilities (optional)", type: "longtext", group: "Additional" },
  { key: "additional_conditions", label: "Additional conditions (optional)", type: "longtext", group: "Additional" },
];

export function defaultTiers(preset = "standard", topTier = false, tier25 = false) {
  return tiersFor(preset, topTier, tier25);
}

const isYes = (v) => v === true || v === "yes" || v === "true" || v === "on";

/** Tiers must start at client 1, run without gaps and end with an open-ended tier. */
export function validateTiers(tiers) {
  const errors = [];
  if (!Array.isArray(tiers) || !tiers.length) return ["Add at least one commission tier."];
  let expected = 1;
  tiers.forEach((tier, i) => {
    const from = Number(tier.from);
    const to = tier.to === null || tier.to === "" || tier.to === undefined ? null : Number(tier.to);
    const bps = Number(tier.bps);
    if (from !== expected) errors.push(`Tier ${i + 1} should start at client ${expected}.`);
    if (to !== null && (!Number.isInteger(to) || to < from)) errors.push(`Tier ${i + 1} ends before it starts.`);
    if (to === null && i !== tiers.length - 1) errors.push(`Only the last tier can be open-ended (client ${from} onward).`);
    if (!Number.isFinite(bps) || bps < 0 || bps > 10000) errors.push(`Tier ${i + 1} needs a percentage between 0 and 100.`);
    expected = (to ?? from) + 1;
  });
  if (tiers[tiers.length - 1].to !== null && tiers[tiers.length - 1].to !== "" && tiers[tiers.length - 1].to !== undefined) errors.push("The last tier must be open-ended so every later client has a rate.");
  return errors;
}

const pct = (bps) => `${(bps / 100).toString()}%`;
const range = (t) => (t.to === null || t.to === undefined || t.to === "" ? (t.from === 1 ? "Every client" : `Client ${t.from} onward`) : t.from === Number(t.to) ? `Client ${t.from}` : `Clients ${t.from}–${t.to}`);

const longDate = (iso) => {
  if (!iso) return "";
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
};

const num = (v, d) => {
  const n = Number(String(v ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : d;
};

export function derivePartnerVars(inputs = {}, { business = {} } = {}) {
  const errors = [];
  const services = isYes(inputs.services_enabled) ? [...[].concat(inputs.services || []).filter((v) => SERVICE_OPTIONS.includes(v)), ...parseLines(inputs.services_custom)] : [];
  if (isYes(inputs.services_enabled) && !services.length) errors.push("Pick at least one additional service, or turn additional service collaboration off.");
  const custom = inputs.commission_preset === "custom" && Array.isArray(inputs.tiers) && inputs.tiers.length;
  const tiers = custom ? inputs.tiers.map((t) => ({ from: Number(t.from), to: t.to === null || t.to === "" || t.to === undefined ? null : Number(t.to), bps: Math.round(Number(t.bps)) })) : defaultTiers(inputs.commission_preset, isYes(inputs.top_tier), isYes(inputs.tier_25));
  errors.push(...validateTiers(tiers));
  const method = inputs.payment_method || "payoneer";
  const basis = inputs.commission_basis || "net_profit";
  const payDays = num(inputs.payment_days, 15);
  const trial = num(inputs.trial_months, 3);
  const trialWords = { 1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six" }[trial] || String(trial);
  const partnerName = String(inputs.partner_legal_name || "").trim();
  const company = String(inputs.partner_company || "").trim();
  const fees = inputs.fees_payer || "partner";

  const methodText = {
    payoneer: "The preferred payment method is Payoneer Payment Request, allowing Milink to pay without opening a full Payoneer account, subject to availability. The Partner shall only submit a payment request after the commission has been earned, confirmed by Milink and become payable.",
    etransfer: "Commission is paid by Interac e-Transfer to the email address or mobile number the Partner has given Milink in writing.",
    paypal: "Commission is paid by PayPal to the PayPal account the Partner has given Milink in writing.",
    bank: "Commission is paid by bank transfer to the account details the Partner has given Milink in writing.",
    cash: "Commission is paid in cash against a receipt signed by the Partner.",
    other: `Commission is paid by ${String(inputs.payment_method_other || "the method agreed between the parties in writing").trim()}.`,
  }[method] || "";
  const feesText = {
    partner: "All applicable transaction, processing, transfer, intermediary-bank, withdrawal and currency-conversion fees are the Partner's responsibility. Any transaction fees charged to Milink will be deducted from the commission payment. Milink is not responsible for additional payment-related fees or for compensating the Partner for currency-conversion losses.",
    shared: "Transaction, processing, transfer and currency-conversion fees are shared equally between Milink and the Partner. The Partner's half is deducted from the commission payment.",
    milink: "Milink pays the transfer fees on commission payments it sends. The Partner is responsible for fees charged by the Partner's own bank or provider when receiving or withdrawing funds.",
  }[fees];

  // Worked example: one initial project, $1,000 paid before tax, $400 direct costs.
  const paid = 100000;
  const costs = basis === "net_profit" ? 40000 : 0;
  const base = paid - costs;
  const exampleRows = tiers.map((t) => {
    const commission = percentOfCents(base, t.bps);
    return [range(t), pct(t.bps), formatCents(commission, { currency: false }), formatCents(base - commission, { currency: false })];
  });

  const vars = {
    business_name: business.name || "Milink Digital Agency",
    business_url: business.url || "https://milink.ca",
    business_email: business.email || "info@milink.ca",
    partner_name: partnerName,
    partner_party: company ? `${company}` : partnerName,
    partner_party_full: company ? `${company}` : partnerName,
    partner_rep_text: company ? `${partnerName}${inputs.partner_rep_title ? `, ${inputs.partner_rep_title}` : ""}` : partnerName,
    partner_email: String(inputs.partner_email || "").trim(),
    effective_long: longDate(inputs.effective_date),
    trial_text: `${trialWords} calendar month${trial === 1 ? "" : "s"}`,
    payment_days: String(payDays),
    notice_days: String(num(inputs.notice_days, 7)),
    tail_days: String(num(inputs.tail_days, 14)),
    has_services: isYes(inputs.services_enabled) && (services.length > 0),
    services_text: services.join(", "),
    // Official address only: never a personal inbox.
    lead_email: business.email || "info@milink.ca",
    lead_days_text: num(inputs.lead_response_days, 1) === 1 ? "one business day" : `${num(inputs.lead_response_days, 1)} business days`,
    deposit_pct: String(num(business.initialPercent, 50)),
    balance_pct: String(100 - num(business.initialPercent, 50)),
    hosting_text: `CAD ${formatCents(num(business.hostingCents, 10000), { currency: false }).replace(/\.00$/, "")}`,
    method_text: methodText,
    fees_text: feesText,
    basis_net: basis === "net_profit",
    basis_gross: basis !== "net_profit",
    returning: (inputs.returning_clients || "yes") === "yes",
    has_extra_sales: Boolean(inputs.extra_sales),
    extra_sales_items: parseLines(inputs.extra_sales),
    has_extra: Boolean(inputs.additional_conditions),
    extra_items: parseLines(inputs.additional_conditions),
    tiers,
    example_rows: exampleRows,
    example_paid: formatCents(paid, { currency: false }),
    example_costs: formatCents(costs, { currency: false }),
    example_base: formatCents(base, { currency: false }),
    tier_count: tiers.length,
    last_tier_pct: pct(tiers[tiers.length - 1]?.bps || 0),
    is_company: Boolean(company),
  };
  return { vars, tiers, errors };
}

export const partnerComputed = {
  commission_tiers(vars) {
    return {
      t: "table",
      head: ["Qualified client sequence", vars.basis_net ? "Rate on project net profit" : "Rate on cleared client payments"],
      rows: vars.tiers.map((t) => [range(t), pct(t.bps)]),
      widths: [0.6, 0.4],
    };
  },
  payment_example(vars) {
    const rows = [["Client payment, before sales tax", vars.example_paid]];
    if (vars.basis_net) rows.push(["Less direct project costs", `(${vars.example_costs})`], ["Commissionable net profit", vars.example_base]);
    else rows.push(["Commissionable amount", vars.example_base]);
    return [
      { t: "table", head: ["Calculation", "Amount"], rows, widths: [0.7, 0.3] },
      { t: "table", head: ["Client sequence", "Rate", "Partner receives", "Milink retains*"], rows: vars.example_rows, widths: [0.36, 0.14, 0.25, 0.25] },
      { t: "note", text: "*Remaining amount before general overhead and income taxes. Example only; actual figures vary." },
    ];
  },
  extra_sales_list: (vars) => ({ t: "ul", items: vars.extra_sales_items }),
  extra_list: (vars) => ({ t: "ul", items: vars.extra_items }),
};

export const partnerTemplateBody = {
  kind: "partner_sales",
  version: "partner-2026-12-10d",
  title: "Sales & Business Development Partner Agreement",
  subtitle: "Independent contractor arrangement | Effective {{effective_long}}",
  variables: PARTNER_VARIABLES,
  sections: [
    {
      id: "parties",
      title: "Parties and effective date",
      blocks: [
        { t: "p", text: "This agreement is between **{{business_name}}** (\"Milink\"), represented by its Authorized Representative, and **{{partner_party_full}}** (\"Partner\"), represented by {{partner_rep_text}}. Each signatory confirms authority to bind the party represented." },
        { t: "p", text: "The agreement takes effect on **{{effective_long}}** if both parties sign and agree to that start date; otherwise it takes effect on the date of the last signature. Approved prospecting from the effective date before signature is covered if both parties sign. The initial trial lasts **{{trial_text}}** from the effective date. Continuation after the trial requires written agreement; accrued rights survive." },
      ],
    },
    {
      id: "scope",
      title: "Scope and relationship",
      blocks: [
        { t: "p", text: "Partner will independently identify prospects, conduct lawful personalized outreach, qualify leads, introduce prospective clients and assist Milink with sales. Services include website design, development, e-commerce, SEO and UI/UX. Partner may use Milink's approved portfolio, packages and prices at {{business_url}}." },
        { t: "p", text: "This is a non-exclusive independent contractor relationship, not employment, a legal partnership or an agency with authority to bind Milink. No fixed salary, guaranteed income, minimum hours or sales quota applies. Partner determines its own work methods, bears its own ordinary expenses and is responsible for applicable taxes and registrations, subject to mandatory law." },
        { t: "p", text: "The Partner manages client communication throughout the sales and project process. Milink handles all official client contracts and payments." },
        { t: "p", text: "**Additional sales responsibilities:**", if: "has_extra_sales" },
        { t: "computed", id: "extra_sales_list" },
      ],
    },
    {
      id: "authority",
      title: "Authority and client relationship",
      blocks: [
        { t: "p", text: "Milink approves all proposals, prices, discounts, scope and contracts. Partner must not sign on Milink's behalf, guarantee results, collect client payments or incur costs for Milink without prior written permission. All client contracts and payments are handled directly by Milink. Milink owns its client contracts and business records; Partner retains its pre-existing business assets." },
      ],
    },
    {
      id: "support",
      title: "Sales support and client contact",
      blocks: [
        { t: "p", text: "Milink provides reasonable technical support, approved marketing materials, service descriptions, project updates and help preparing customized quotations. Partner remains the client's primary contact throughout the sales and project process and collects the client's requirements, logos, images, content and other materials needed for the project. Milink keeps final authority over pricing, project scope, contracts, payments and technical delivery." },
      ],
    },
    {
      id: "client_terms",
      title: "Client prices and payment terms",
      blocks: [
        { t: "p", text: "Partner presents Milink's standard client terms accurately:" },
        { t: "ul", items: ["{{deposit_pct}}% of the website price is paid upfront, before the project starts.", "The remaining {{balance_pct}}% is paid when the project is complete, before final delivery.", "Extended instalment plans are not offered.", "Hosting and domain registration are separate from the website price: about {{hosting_text}} per year for a standard website, depending on its requirements.", "Partner must tell the client about these hosting and domain costs before the sale is closed."] },
      ],
    },
    {
      id: "leads",
      title: "Lead registration and attribution",
      blocks: [
        { t: "p", text: "Before substantive sales activity or introduction, Partner submits the prospect's business name, contact details, source, date and opportunity to {{lead_email}} or a shared tracker approved by Milink. Milink aims to confirm acceptance or rejection in writing within {{lead_days_text}}. Existing Milink clients, active leads already recorded, duplicate referrals and unapproved leads are excluded unless Milink approves them in writing (see Returning clients in the Commission section). The first valid accepted referral receives attribution; any shared credit must be agreed in writing before contracting. Milink will maintain a record accessible to Partner for its own leads." },
      ],
    },
    {
      id: "commission",
      title: "Commission",
      blocks: [
        { t: "p", text: "A distinct, accepted new client qualifies toward the Partner's cumulative commission tier once the client's initial contract has been signed by both Milink and the client, and the first client payment has cleared." },
        { t: "p", text: "This qualification determines the applicable commission rate only and does not establish an entitlement to immediate commission payment." },
        { t: "p", text: "Commission is earned and becomes payable only when all conditions specified in Section 8 have been satisfied, including full project completion, receipt of the client's full cleared payment, and determination of the final commissionable net profit." },
        { t: "p", text: "Only distinct, qualifying new clients count toward the cumulative client count that sets Partner's rate. Clients are counted cumulatively from the effective date, not monthly. A project's rate is fixed when it qualifies; a later change in rate is not retroactive." },
        { t: "computed", id: "commission_tiers" },
        { t: "p", text: "There is no commission cap. Additional projects from an existing client never increase the cumulative client count. Automatic renewals, hosting, domain renewals and existing recurring maintenance services do not earn commission. Fully cancelled or refunded contracts do not count toward the client count; this does not retroactively change the rates of other qualified contracts." },
        { t: "p", text: "**Returning clients:** a new project that Partner actively secures for an existing Milink client becomes eligible for commission once Milink approves it in writing. Its rate is Partner's current qualified rate at the time that project qualifies, and the commission is earned and payable only under Section 8. It does not count as a new client.", if: "returning" },
        { t: "p", text: "**Returning clients:** additional projects for existing Milink clients do not earn commission unless Milink agrees otherwise in writing.", ifNot: "returning" },
      ],
    },
    {
      id: "payment",
      title: "Calculation and payment",
      blocks: [
        { t: "p", text: "**Commissionable net profit** = cleared client payments for the qualifying project, excluding sales taxes, less refunds, chargebacks and documented direct project costs (e.g., project-specific hosting, licences, payment processing, subcontractors and agreed direct delivery labour). General overhead, income tax, and the sales commission itself are not deducted. Negative or zero profit yields no commission.", if: "basis_net" },
        { t: "p", text: "**Commissionable amount** = cleared client payments for the qualifying project, excluding sales taxes, less refunds and chargebacks.", if: "basis_gross" },
        { t: "p", text: "**Sales taxes are not revenue.** GST, HST and any other sales tax that Milink charges a client is collected for the government and is excluded from the amount used to calculate commission. It is left out once, at the start, and is not deducted again later. Example: website development CAD $1,000 plus HST CAD $130 means the client pays CAD $1,130, and CAD $1,000 is the revenue used for commission, before direct project costs." },
        { t: "p", text: "All calculations are in Canadian dollars (CAD). Commission becomes payable only when all of the following are true: the project is fully completed; the client has paid the full contract amount; all client payments have cleared; and the final commissionable net profit has been determined. No commission is paid on deposits, advance payments, incomplete projects or outstanding client balances. Milink then pays within **{{payment_days}} calendar days**, subject to receipt of a valid invoice if required." },
        { t: "p", text: "Milink calculates commission accurately and in good faith under this agreement. Each payment comes with a payment confirmation showing:" },
        { t: "ul", items: ["Project reference", "Applicable commission percentage", "Gross commission amount", "Applicable payment fees", "Final commission payment"] },

        { t: "p", text: "Milink's internal operating expenses, accounting records, supplier agreements and profitability are confidential, and Milink is not required to share them, except where applicable law requires disclosure. Each fee is deducted only once. The Partner may question a payment confirmation in writing within 30 days of receiving it; after that it is treated as accepted. Statutory withholding, if required, will be documented." },
        { t: "p", text: "**Payment method:** {{method_text}} Alternative payment methods may be used upon mutual agreement in writing." },
        { t: "p", text: "{{fees_text}}" },
      ],
    },
    {
      id: "cancellations",
      title: "Cancelled projects, refunds and chargebacks",
      blocks: [
        { t: "p", text: "If a client cancels a project before it is completed, does not complete payment, or receives a full refund, no commission is owed for that project. A non-refundable client deposit that Milink keeps after a cancellation does not earn commission." },
        { t: "p", text: "If a completed project later has a partial refund or chargeback, the commission is recalculated on the eligible net profit that remains. If commission was already paid and the matching client payment is later refunded or reversed, Milink may recover the excess by deducting it from future commission payments or, if no future commission is due, by asking the Partner to repay it." },
        { t: "p", text: "Ending this agreement does not cancel commission legitimately earned on projects that were completed and fully paid. This section applies subject to any mandatory applicable law." },
      ],
    },
    {
      id: "example",
      title: "Illustrative payment example (CAD)",
      blocks: [
        { t: "p", text: "Assume one initial project is fully paid, with no sales tax included in the amounts below. The same amount is used to illustrate each tier independently." },
        { t: "computed", id: "payment_example" },
      ],
    },
    {
      id: "technical",
      title: "Additional service collaboration",
      if: "has_services",
      blocks: [
        { t: "p", text: "Besides sales, the Partner may provide these services to Milink projects: **{{services_text}}**." },
        { t: "p", text: "Each piece of such work needs a separate written agreement covering project scope, deliverables, compensation, delivery deadlines, intellectual property and payment terms before work starts. This compensation is separate from sales commission and counts as a direct project cost when calculating project net profit. This section does not guarantee the Partner any technical projects or additional income." },
      ],
    },
    {
      id: "confidentiality",
      title: "Confidentiality, brand and compliance",
      blocks: [
        { t: "p", text: "Both parties will protect non-public commercial information and prospect/client data, use it only for authorized work, and return or securely delete it when no longer needed, subject to legal recordkeeping. Partner may use approved Milink materials solely for this engagement and must stop use on termination. Partner must not misrepresent affiliation, divert accepted leads away from Milink, or misuse contact data." },
        { t: "p", text: "Both parties must follow applicable privacy, marketing, anti-spam and anti-bribery laws, including Canada's Anti-Spam Legislation (CASL) where applicable. Partner must keep outreach and consent records, identify the sender and provide opt-out mechanisms where required, respect opt-outs, and avoid unlawful scraping, spam or misleading claims. Report suspected data incidents promptly to Milink." },
      ],
    },
    {
      id: "ending",
      title: "Ending the agreement",
      blocks: [
        { t: "p", text: "Either party may end this agreement with {{notice_days}} calendar days' written notice by email. Either may terminate immediately for material breach, fraud, unlawful conduct or serious misuse of confidential information or brand. No new outreach is authorized after termination or expiry." },
        { t: "p", text: "**Projects that already qualified.** A project that qualified before termination or expiry (the client contract was signed by both Milink and the client, and the initial client payment cleared) remains eligible for commission even if it is completed after the partnership ends. Its commission is earned and payable only when the conditions in Section 8 are met: full project completion, full cleared client payment and determination of the final commissionable net profit." },
        { t: "p", text: "**Approved leads that have not yet qualified.** Leads officially registered and approved by Milink before termination or expiry are protected for only **{{tail_days}} calendar days** afterward. If such a lead becomes a qualifying client within that period, its project is treated as a qualified project under the paragraph above, at the applicable cumulative tier, unless the specific referral was fraudulent or unlawful. After that period no commission is owed for registered leads that have not qualified. The {{tail_days}}-day period applies only to a lead becoming a qualifying client; it is not a deadline for completing projects that have already qualified." },
        { t: "p", text: "**No commission after the end, except as above.** Cancelled, incomplete, unpaid, fully refunded or unprofitable projects do not generate commission (see Sections 8 and 9). New projects or additional services that arise after termination or expiry are not commissionable unless separately agreed in writing, except for qualifying protected leads under the {{tail_days}}-day provision above." },
      ],
    },
    {
      id: "additional",
      title: "Additional conditions",
      blocks: [
        { t: "computed", id: "extra_list" },
      ],
      if: "has_extra",
    },
    {
      id: "general",
      title: "General terms",
      flag: "Draft provision carried over from your approved Partner Agreement: please review with a professional before first use.",
      blocks: [
        { t: "p", text: "The parties will first attempt to resolve disputes in good faith by written discussion. This agreement is governed by Ontario law and applicable Canadian federal law, with Ontario courts as the agreed forum, subject to mandatory applicable law. Nothing waives non-waivable legal rights. This document is the entire agreement on these matters; changes require written agreement by both parties. If any provision is unenforceable, the remainder continues. Notices are sent to the email addresses identified in this agreement." },
      ],
    },
    {
      id: "acceptance",
      title: "Signatures and acceptance",
      blocks: [
        { t: "p", text: "By signing, each party confirms that it has read, understood and agreed to this agreement, including the commission and payment example. The parties consent to electronic signatures and exchange of signed PDF copies; counterparts together form one agreement. Each party should retain a fully signed copy." },
      ],
    },
  ],
};
