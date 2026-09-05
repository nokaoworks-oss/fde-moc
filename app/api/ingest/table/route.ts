import { NextResponse } from "next/server";
import { parseTable, inferColumns, SUPPORTED_EXT } from "@/lib/ingest/table";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PREVIEW_ROWS = 200; // ビューは先頭 N 行を返す（全件数は別途返す）

/**
 * 汎用テーブル取込のプレビュー: アップロードされた CSV/TSV/Excel/JSON を解析し、
 * 決定した構造（列名＋推定型）と行データを返す。永続化しない独立ビューア。
 */
async function postRoute(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file required" }, { status: 400 });
  }
  if (!SUPPORTED_EXT.test(file.name)) {
    return NextResponse.json(
      { error: "CSV / TSV / Excel(xlsx,xls) / JSON のみ対応" },
      { status: 400 },
    );
  }

  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const table = parseTable(file.name, buf);
    const columns = inferColumns(table);
    return NextResponse.json({
      file: file.name,
      columns,
      rowCount: table.rows.length,
      rows: table.rows.slice(0, PREVIEW_ROWS),
      encoding: table.encoding, // 推定した文字コードは画面に出す（黙って決めない）
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "ファイルを解析できませんでした（形式をご確認ください）" },
      { status: 422 },
    );
  }
}

export const POST = withRoute(postRoute);
