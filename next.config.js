import { SERVICE_SLUGS } from "./src/data/serviceDetails.js";
/** @type {import('next').NextConfig} */

// Security headers for every route (HSTS is already sent by Vercel). All are enforced. The
// Content-Security-Policy was report-only until the site and the logged-in dashboard (Supabase realtime and
// storage, PDF previews in a frame, Stripe redirects, push service worker, uploads) were tested with it
// enforced on 2026-10-30. Violations are still POSTed to /api/csp-report (Vercel function logs). Anything
// new that loads from another site must be added here first. See PROJECT_CONTEXT.md section 9.
const isDev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com",
  "frame-src 'self' blob: https://challenges.cloudflare.com https://*.supabase.co",
  "media-src 'self' blob: https://*.supabase.co",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'self'",
  "report-uri /api/csp-report",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Content-Security-Policy", value: csp },
];

const nextConfig = {
  // pdf.js (used only on the signing page) references the optional Node "canvas" package; browsers don't need it.
  webpack: (config) => {
    config.resolve.alias = { ...(config.resolve.alias || {}), canvas: false };
    return config;
  },
  reactStrictMode: true,
  poweredByHeader: false,
  // Old short service URLs (/services/web etc.) moved to descriptive slugs on 2026-11-03.
  async redirects() {
    return Object.entries(SERVICE_SLUGS).map(([id, slug]) => ({
      source: `/services/${id}`,
      destination: `/services/${slug}`,
      permanent: true,
    }));
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
