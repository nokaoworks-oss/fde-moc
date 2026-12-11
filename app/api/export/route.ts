import { NextResponse } from "next/server";
import { z } from "zod";
import { fromDataset, fromObjectType, fromDashboard, fromAnalysis } from "@/lib/export/sources";
import { docToCsv } from "@/lib/export/csv";
import { docToMarkdown } from "@/lib/export/markdown";
import { docToXlsx } from "@/lib/export/xlsx";
import { contourPath } from "@/lib/ontology/schema";
import type { ExportDoc } from "@/lib/export/types";
import { withRoute } from "@/lib/api/with-validation";
import { currentAccess, requireObject } from "@/lib/accounts/context";
import { canOpenDashboard } from "@/lib/accounts/scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 書き出しの唯一の入口。**形式を作る場所はここだけ。**
 *
 * GET —— 住所で指すもの（リンクで渡せる）
 *   対象: ?dataset=<id> / ?type=<型> / ?dashboard=<id>（+ ?p_<名>=値）
 * POST —— 画面の中にしか無いもの
 *   対象: 分析ボードの下書き（{ analysis, pathId }）。保存を求めると探っている
 *   途中が書き出せず、保存済みの定義で出すと画面の表と中身が食い違う。
 *
 * 形式: format=csv | xlsx | md（既定 csv）。どちらの口も同じ ExportDoc に
 * 揃えてから形式に変えるので、形式が増えても直す場所は 1 つ。
 *
 * 業務固有の分岐は持たない。会計データ一式を Excel 1 ブックで渡す、
 * 月次の数字を Markdown で Git に残す、といった使い方が同じ経路でできる。
 */

/** ExportDoc を、指定の形式のダウンロード応答にする。 */
function download(doc: ExportDoc, format: string): NextResponse {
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

async function getRoute(req: Request) {
  const q = new URL(req.url).searchParams;
  const format = (q.get("format") ?? "csv").toLowerCase();

  let doc: ExportDoc | null = null;
  if (q.get("dataset")) doc = await fromDataset(q.get("dataset")!);
  else if (q.get("type")) {
    await requireObject(q.get("type")!);
    doc = await fromObjectType(q.get("type")!);
  } else if (q.get("dashboard")) {
    // 画面で開けない業務アプリは、書き出しでも出せない
    // ―― 片方だけ塞ぐと、塞いだつもりの穴になる
    if (!canOpenDashboard(await currentAccess(), q.get("dashboard")!))
      return NextResponse.json({ error: "この業務アプリを開く権限がありません" }, { status: 403 });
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
  return download(doc, format);
}

/**
 * 分析ボードの書き出し。画面が持っている分析をそのまま受け取る。
 *
 * ブラウザのフォーム送信（application/x-www-form-urlencoded）で来るので、
 * 分析は JSON 文字列の欄として渡す ―― fetch で受けてから Blob に組み直すと、
 * 保存ダイアログの出し方がブラウザごとに変わる。
 */
const postBody = z.object({
  analysis: z.string().min(1),
  pathId: z.string().min(1),
  format: z.string().default("csv"),
});
const analysisBody = z.object({ paths: z.array(contourPath).min(1) });

async function postRoute(req: Request) {
  const form = await req.formData();
  const parsed = postBody.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success)
    return NextResponse.json({ error: "analysis / pathId が必要です" }, { status: 400 });

  let raw: unknown;
  try {
    raw = JSON.parse(parsed.data.analysis);
  } catch {
    return NextResponse.json({ error: "分析の形が読めません" }, { status: 400 });
  }
  const analysis = analysisBody.safeParse(raw);
  if (!analysis.success)
    return NextResponse.json({ error: "分析の形が定義と合いません" }, { status: 400 });

  const doc = await fromAnalysis(analysis.data, parsed.data.pathId);
  if (!doc) return NextResponse.json({ error: "対象が見つかりません" }, { status: 404 });
  return download(doc, parsed.data.format.toLowerCase());
}

export const GET = withRoute(getRoute);
export const POST = withRoute(postRoute);
