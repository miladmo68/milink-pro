import TestimonialsPageContent from "./TestimonialsPageContent.jsx";

export const metadata = {
  title: { absolute: "Client Testimonials — MiLink" },
  description:
    "What clients say about MiLink: web design, e-commerce, SEO, UI/UX, branding, and maintenance services in Toronto.",
  alternates: {
    canonical: "https://milink.ca/testimonials",
  },
};

export default function TestimonialsPage() {
  return <TestimonialsPageContent />;
}
