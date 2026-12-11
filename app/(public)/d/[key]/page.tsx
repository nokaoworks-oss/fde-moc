import { notFound } from "next/navigation";
import { PublicDashboardBody } from "@/components/public-dashboard-body";
import { publicView } from "@/lib/publish/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 公開ダッシュボード。鍵は URL にしか無い（画面にも出さない）。
 *
 * **出すのは公開した時点の写し。** 開くたびに計算し直さないので、管理者が
 * 件数を確かめて承認した中身が、データの入れ替わりで静かに変わることがない。
 *
 * **クライアント JS を 1 行も送らない。** グラフは `components/charts.tsx` の
 * 純粋な SVG/DOM なのでサーバで描ける。
 *
 * 同じ中身は `lib/publish/export.tsx` が **静的 HTML にも書き出す**
 * （`publishDirFor`）。別サーバに配ると、公開側にはアプリも DB も要らない。
 * この経路は手元で確かめるときと、静的配信を使わない構成のために残してある。
 *
 * 無い鍵・止めた公開・消えたアプリは `notFound()`（＝ 404）。200 で空のページを
 * 出すと「中身が無い」と「公開されていない」が区別できない。
 */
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
