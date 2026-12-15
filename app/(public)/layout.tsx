import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function PublicLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="mx-auto max-w-5xl px-4 py-8">{children}</div>;
}
