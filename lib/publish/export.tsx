import { PublicDashboardBody } from "@/components/public-dashboard-body";
import { PUBLIC_CSS } from "@/lib/publish/css";
import type { PublicView } from "@/lib/publish/page";

export async function renderPublicHtml(view: PublicView): Promise<string> {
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
