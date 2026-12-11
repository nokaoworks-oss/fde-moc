import { PublicDashboardBody } from "@/components/public-dashboard-body";
import { PUBLIC_CSS } from "@/lib/publish/css";
import type { PublicView } from "@/lib/publish/page";

/**
 * 公開ページを **1 枚の静的 HTML** にする。JS も外部ファイルも無い。
 *
 * これを別サーバに置くと、公開側にはアプリも DB も要らない:
 *  - 住民のアクセスが集中しても、職員の業務画面は巻き添えにならない
 *  - 公開側から被災者台帳には **物理的に届かない**（そこに何も無い）
 *  - 細い回線のスマホでも開く（約 10KB。Next で描くと土台だけで 171KB）
 *
 * 中身は写しなので、ここで固めた HTML が古くなることはあっても
 * 勝手に変わることはない ―― 変えるには人がもう一度公開し直す。
 */
export async function renderPublicHtml(view: PublicView): Promise<string> {
  // Next は `react-dom/server` の静的 import を止める（クライアントに混ざると
  // 危ないため）。ここは書き出し専用で、ブラウザには一切行かないので実行時に読む。
  const { renderToStaticMarkup } = await import("react-dom/server");
  const body = renderToStaticMarkup(
    <div className="mx-auto max-w-5xl px-4 py-8">
      <PublicDashboardBody view={view} />
    </div>,
  );
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(view.title)}</title>
<style>${PUBLIC_CSS}</style>
</head>
<body>${body}</body>
</html>
`;
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}
