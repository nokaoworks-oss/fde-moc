import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { computeDashboard } from "@/lib/dashboard/compute";
import { loadRegistry } from "@/lib/defs/loader";
import { ReportView } from "@/components/report-view";
import { NotPermitted } from "@/components/not-permitted";
import { isAccessError } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : undefined;
  const chosen: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp))
    if (k.startsWith("p_") && typeof v === "string") chosen[k.slice(2)] = v;
  let dash;
  try {
    dash = await computeDashboard(id, chosen);
  } catch (e) {
    if (isAccessError(e)) return <NotPermitted message={e.message} />;
    throw e;
  }
  if (!dash) return <NotPermitted message="この業務アプリは見つかりません（削除された可能性があります）。" />;
  const print = (await loadRegistry()).printSettings;
  const subtitle = dash.params.map((p) => `${p.label}: ${p.value}`).join("　");
  const printedAt = new Date().toLocaleString("ja-JP", { dateStyle: "long", timeStyle: "short" });

  return (
    <div className="space-y-3">
      <div className="print:hidden">
        <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
          <ChevronLeft className="size-4" /> 業務アプリへ戻る
        </Link>
      </div>
      <ReportView
        title={dash.title}
        subtitle={subtitle}
        tiles={dash.tiles}
        printedAt={printedAt}
        organization={print.organization}
        note={print.note}
        dashboardId={dash.id}
        params={chosen}
      />
    </div>
  );
}
