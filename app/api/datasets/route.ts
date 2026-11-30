import { NextResponse } from "next/server";
import { z } from "zod";
import { parseTable, SUPPORTED_EXT, unsupportedMessage } from "@/lib/ingest/table";
import { attributeType } from "@/lib/ontology/schema";
import { registerDataset, listDatasets, DuplicateKeyError } from "@/lib/datasets/store";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const columnsSchema = z
  .array(
    z.object({
      source: z.string().min(1), // 取込元の列名
      name: z.string().min(1), // 確定後の列名
      type: attributeType, // 確定した型
    }),
  )
  .min(1);

/** 登録済みデータセットの一覧 */
async function getRoute() {
  return NextResponse.json({ datasets: await listDatasets() });
}

/**
 * 取込データをスキーマ確定して登録する。元ファイル＋確定スキーマ（列名/型）を受け取り、
 * 全行を解析して物理テーブルに永続化する。プレビュー(先頭N行)ではなく全件を登録する。
 */
async function postRoute(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const name = String(form?.get("name") ?? "").trim();
  if (!(file instanceof File))
    return NextResponse.json({ error: "file required" }, { status: 400 });
  if (!name)
    return NextResponse.json({ error: "データセット名を入力してください" }, { status: 400 });
  if (!SUPPORTED_EXT.test(file.name))
    return NextResponse.json({ error: unsupportedMessage(file.name) }, { status: 400 });

  let columns: z.infer<typeof columnsSchema>;
  try {
    columns = columnsSchema.parse(JSON.parse(String(form?.get("columns"))));
  } catch {
    return NextResponse.json({ error: "列定義が不正です" }, { status: 400 });
  }

  // 確定名を一意化（重複はサフィックス）。行は取込元列(source)から確定名へ移す。
  const seen = new Map<string, number>();
  const finalCols = columns.map((col) => {
    const cnt = seen.get(col.name) ?? 0;
    seen.set(col.name, cnt + 1);
    return { ...col, name: cnt > 0 ? `${col.name}_${cnt + 1}` : col.name };
  });

  let table;
  try {
    table = parseTable(file.name, Buffer.from(await file.arrayBuffer()));
  } catch {
    return NextResponse.json({ error: "ファイルを解析できませんでした" }, { status: 422 });
  }

  const rows = table.rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const col of finalCols) o[col.name] = r[col.source];
    return o;
  });

  try {
    const meta = await registerDataset({
      name,
      columns: finalCols.map((c) => ({ name: c.name, type: c.type })),
      rows,
    });
    return NextResponse.json({ ok: true, dataset: meta });
  } catch (e) {
    // 主キー（先頭列）重複は取り込みを拒否
    if (e instanceof DuplicateKeyError)
      return NextResponse.json({ error: e.message }, { status: 409 });
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "登録に失敗しました" },
      { status: 422 },
    );
  }
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
