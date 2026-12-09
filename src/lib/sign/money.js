// Money is always whole cents (integers). Never use floating point for amounts.
// Percentages are basis points (1% = 100 bps) so 13% HST is 1300.

export const CURRENCY = "CAD";

/** "699", "699.50", "$1,299.5" -> 69900 / 69950 / 129950. Returns null when invalid. */
export function parseMoneyToCents(input) {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) return null;
    return Math.round(input * 100);
  }
  const cleaned = String(input ?? "").replace(/[\s$,]/g, "").replace(/^CAD/i, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

export function formatCents(cents, { currency = true } = {}) {
  const value = Math.trunc(Number(cents) || 0);
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const text = `${sign}$${whole}.${String(abs % 100).padStart(2, "0")}`;
  return currency ? `CAD ${text}` : text;
}

/** Round-half-up percentage of an amount in cents, using integer maths only. */
export function percentOfCents(cents, bps) {
  const c = Math.trunc(Number(cents) || 0);
  const b = Math.trunc(Number(bps) || 0);
  const product = c * b;
  return Math.sign(product) * Math.floor((Math.abs(product) + 5000) / 10000);
}

export const HOSTING_MODES = {
  milink_hosting_domain: "Hosting and domain provided by Milink",
  client_own: "Client provides their own hosting and domain",
  hosting_only: "Hosting only (provided by Milink)",
  domain_only: "Domain only (registered by Milink)",
  custom: "Custom annual hosting and domain price",
};

export const HOSTING_TIMINGS = {
  initial: "Charged with the initial payment",
  final: "Charged with the final payment",
  separate: "Invoiced separately",
};

/**
 * Builds the full price breakdown for a website agreement.
 *
 * - Development price + additional services (minus discount) are split into an
 *   initial and a final payment (default 50/50; any odd cent goes to the final).
 * - Hosting/domain is a separate line, charged with the initial payment by
 *   default (configurable) and renewed yearly outside this contract's price.
 * - Tax is computed once on the taxable total and allocated between payments so
 *   the parts always add up exactly.
 */
export function computeQuote({
  developmentCents = 0,
  additionalLines = [],
  discountCents = 0,
  hostingMode = "milink_hosting_domain",
  hostingCents = 10000,
  hostingTiming = "initial",
  hostingTaxable = true,
  initialPercentBps = 5000,
  taxBps = 0,
} = {}) {
  const dev = clampCents(developmentCents);
  const extras = (additionalLines || []).map((line) => ({ label: String(line.label || "").trim(), cents: clampCents(line.cents) })).filter((line) => line.label || line.cents);
  const extrasTotal = extras.reduce((sum, line) => sum + line.cents, 0);
  const discount = Math.min(clampCents(discountCents), dev + extrasTotal);
  const workSubtotal = dev + extrasTotal - discount;

  const hostingIncluded = hostingMode !== "client_own";
  const hosting = hostingIncluded ? clampCents(hostingCents) : 0;
  const bps = Math.min(Math.max(Math.trunc(Number(initialPercentBps)) || 0, 0), 10000);

  const workInitial = percentOfCents(workSubtotal, bps);
  const workFinal = workSubtotal - workInitial;

  const hostInitial = hostingTiming === "initial" ? hosting : 0;
  const hostFinal = hostingTiming === "final" ? hosting : 0;
  const hostSeparate = hostingTiming === "separate" ? hosting : 0;

  const initialSubtotal = workInitial + hostInitial;
  const finalSubtotal = workFinal + hostFinal;
  const subtotal = workSubtotal + hosting;

  const taxableBase = workSubtotal + (hostingTaxable ? hosting : 0);
  const tax = percentOfCents(taxableBase, taxBps);
  const taxableInitial = workInitial + (hostingTaxable ? hostInitial : 0);
  const taxableSeparate = hostingTaxable ? hostSeparate : 0;
  const taxInitial = Math.min(tax, percentOfCents(taxableInitial, taxBps));
  const taxSeparate = Math.min(tax - taxInitial, percentOfCents(taxableSeparate, taxBps));
  const taxFinal = tax - taxInitial - taxSeparate;

  return {
    developmentCents: dev,
    additionalLines: extras,
    additionalTotalCents: extrasTotal,
    discountCents: discount,
    workSubtotalCents: workSubtotal,
    hostingMode,
    hostingTiming,
    hostingCents: hosting,
    subtotalCents: subtotal,
    taxBps: Math.max(0, Math.trunc(Number(taxBps)) || 0),
    taxCents: tax,
    totalCents: subtotal + tax,
    initialPercentBps: bps,
    initialPaymentCents: initialSubtotal + taxInitial,
    finalPaymentCents: finalSubtotal + taxFinal,
    separateInvoiceCents: hostSeparate + taxSeparate,
    // What the client pays before/at the first invoice, with hosting folded in when timed "initial".
    firstYearTotalCents: workSubtotal + hosting,
  };
}

function clampCents(value) {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
