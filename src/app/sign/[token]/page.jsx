import SignClient from "./SignClient.jsx";

export const metadata = {
  title: "Review and sign | Milink",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function SignPage({ params }) {
  return <SignClient token={params.token} />;
}
