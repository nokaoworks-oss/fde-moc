import { PublicDashboardView } from "@/components/public-dashboard-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 公開ダッシュボード。鍵は URL にしか無い（画面にも出さない）。
 *
 * 中身の取得は client から `/api/public/dashboard` を呼ぶ。
 * server component から直に計算すると、権限で止まったときに本番では
 * メッセージが伏せられ「壊れた」と区別できなくなる（`app/(workspace)/error.tsx` の理由と同じ）。
 */
export default async function PublicDashboardPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  return <PublicDashboardView publishKey={key} />;
}
