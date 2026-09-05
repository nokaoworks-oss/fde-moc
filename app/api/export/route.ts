import { NextResponse } from "next/server";
import { fromDataset, fromObjectType, fromDashboard } from "@/lib/export/sources";
import { docToCsv } from "@/lib/export/csv";
import { docToMarkdown } from "@/lib/export/markdown";
import { docToXlsx } from "@/lib/export/xlsx";
import type { ExportDoc } from "@/lib/export/types";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 書き出しの唯一の入口。
 *   対象: ?dataset=<id> / ?type=<型> / ?dashboard=<id>（+ ?p_<名>=値）
 *   形式: ?format=csv | xlsx | md（既定 csv）
 *
 * 業務固有の分岐は持たない。会計データ一式を Excel 1 ブックで渡す、
 * 月次の数字を Markdown で Git に残す、といった使い方が同じ経路でできる。
 */
async function getRoute(req: Request) {
  const q = new URL(req.url).searchParams;
  const format = (q.get("format") ?? "csv").toLowerCase();

  let doc: ExportDoc | null = null;
  if (q.get("dataset")) doc = await fromDataset(q.get("dataset")!);
  else if (q.get("type")) doc = await fromObjectType(q.get("type")!);
  else if (q.get("dashboard")) {
    const chosen: Record<string, string> = {};
    for (const [k, v] of q.entries()) if (k.startsWith("p_")) chosen[k.slice(2)] = v;
    doc = await fromDashboard(q.get("dashboard")!, chosen);
  } else {
    return NextResponse.json(
      { error: "dataset / type / dashboard のいずれかを指定してください" },
      { status: 400 },
    );
  }
  if (!doc) return NextResponse.json({ error: "対象が見つかりません" }, { status: 404 });

  // ファイル名は日本語のままにしたいので RFC5987 の filename* で渡す
  const stamp = new Date().toISOString().slice(0, 10);
  const base = `${doc.title}_${stamp}`;
  const disp = (ext: string) =>
    `attachment; filename="export_${stamp}.${ext}"; filename*=UTF-8''${encodeURIComponent(base)}.${ext}`;

  if (format === "xlsx") {
    const buf = docToXlsx(doc);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": disp("xlsx"),
      },
    });
  }
  if (format === "md") {
    const printedAt = new Date().toLocaleString("ja-JP", { dateStyle: "long", timeStyle: "short" });
    return new NextResponse(docToMarkdown(doc, printedAt), {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": disp("md"),
      },
    });
  }
  return new NextResponse(docToCsv(doc), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": disp("csv"),
    },
  });
}

export const GET = withRoute(getRoute);
