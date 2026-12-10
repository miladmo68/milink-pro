import { BASE_URL } from "../config/site.js";

export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/social/", "/sign/"],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
