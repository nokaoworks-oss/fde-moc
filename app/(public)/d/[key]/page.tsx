import { notFound } from "next/navigation";
import { PublicDashboardBody } from "@/components/public-dashboard-body";
import { publicView } from "@/lib/publish/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function PublicDashboardPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  const view = await publicView(key);
  if (!view) notFound();
  return <PublicDashboardBody view={view} />;
}
