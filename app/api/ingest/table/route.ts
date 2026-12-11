import { NextResponse } from "next/server";
import {
  parseTable,
  inferColumns,
  SUPPORTED_EXT,
  unsupportedMessage,
} from "@/lib/ingest/table";
import { tableDoubts } from "@/lib/ingest/doubts";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PREVIEW_ROWS = 200; // ビューは先頭 N 行を返す（全件数は別途返す）

/**
 * 汎用テーブル取込のプレビュー: アップロードされた CSV/TSV/Excel を解析し、
 * 決定した構造（列名＋推定型）と行データを返す。永続化しない独立ビューア。
 *
 * 推定した型のうち根拠が弱いものは `doubts` に添えて返す ―― 型は最初の
 * 取り込みで確定し、あとから直す口が無いので、疑わしいものは人に決めさせる。
 */
async function postRoute(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file required" }, { status: 400 });
  }
  if (!SUPPORTED_EXT.test(file.name)) {
    return NextResponse.json({ error: unsupportedMessage(file.name) }, { status: 400 });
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
      // 推定の根拠が弱い列。**全行**から見る（先頭 200 行だけ見ると、
      // 201 行目以降の 007 を見落としたまま「疑義なし」で確定してしまう）
      doubts: tableDoubts(table, columns),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "ファイルを解析できませんでした（形式をご確認ください）" },
      { status: 422 },
    );
  }
}

export const POST = withRoute(postRoute);
