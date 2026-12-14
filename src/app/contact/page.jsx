import ContactPageContent from "./ContactPageContent.jsx";
import { BUSINESS } from "../../config/business.js";

export const metadata = {
  title: { absolute: "Contact — Book a Call with MiLink" },
  description:
    `Get in touch with MiLink for web design, e-commerce, SEO, and branding. Call ${BUSINESS.phone.display} or send a message.`,
  alternates: {
    canonical: "https://milink.ca/contact",
  },
};

export default function ContactPage() {
  return <ContactPageContent />;
}
