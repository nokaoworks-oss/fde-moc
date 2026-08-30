import { NextResponse } from "next/server";
import {
  getDataset,
  getDatasetMeta,
  deleteDataset,
  replaceImportedRows,
  upsertRows,
  setFolder,
  renameDataset,
  DuplicateKeyError,
} from "@/lib/datasets/store";
import { parseTable, SUPPORTED_EXT } from "@/lib/ingest/table";
import { recomputeDataset } from "@/lib/datasets/transform";
import { deletePipelineDef, loadRegistry } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** データセットのメタ＋行を返す（?limit= で件数指定。既定200・上限10万）。 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const raw = Number(new URL(req.url).searchParams.get("limit"));
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 100_000) : 200;
  const ds = await getDataset(id, limit);
  if (!ds) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(ds);
}

/**
 * 取込元データセットのデータを更新する。mode=replace（既定）は全行入れ替え、
 * mode=merge は主キーで照合し一致は上書き・不一致は追加（差分マージ）。
 * その後、依存する派生データセットを連鎖再計算する。
 */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  if (!meta) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json(
      { error: "派生データセットは差し替えできません（再計算を使ってください）" },
      { status: 400 },
    );

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File))
    return NextResponse.json({ error: "file required" }, { status: 400 });
  if (!SUPPORTED_EXT.test(file.name))
    return NextResponse.json({ error: "対応外の形式です" }, { status: 400 });

  const mode = String(form?.get("mode") ?? "replace");

  let rows: Record<string, unknown>[];
  try {
    const table = parseTable(file.name, Buffer.from(await file.arrayBuffer()));
    rows = table.rows.map((r) => {
      const o: Record<string, unknown> = {};
      meta.columns.forEach((col, i) => {
        o[col.name] = r[table.columns[i]];
      });
      return o;
    });
  } catch {
    return NextResponse.json({ error: "ファイルを解析できませんでした" }, { status: 422 });
  }

  try {
    if (mode === "merge") {
      const result = await upsertRows(id, rows);
      if (!result) return NextResponse.json({ error: "not found" }, { status: 404 });
      const recomputed = await recomputeDataset(id);
      return NextResponse.json({ ok: true, ...result, recomputed });
    }
    await replaceImportedRows(id, rows);
    const recomputed = await recomputeDataset(id);
    return NextResponse.json({ ok: true, rowCount: rows.length, recomputed });
  } catch (e) {
    if (e instanceof DuplicateKeyError)
      return NextResponse.json({ error: e.message }, { status: 409 });
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "更新に失敗しました" },
      { status: 422 },
    );
  }
}

/** データセットのメタ情報を部分更新する（name / folder）。 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { folder?: string; name?: string };
  if (body.folder === undefined && body.name === undefined)
    return NextResponse.json({ error: "name or folder required" }, { status: 400 });
  if (body.name !== undefined) {
    const ok = await renameDataset(id, body.name);
    if (!ok) return NextResponse.json({ error: "unknown dataset or empty name" }, { status: 400 });
  }
  if (body.folder !== undefined) {
    const ok = await setFolder(id, body.folder);
    if (!ok) return NextResponse.json({ error: "unknown dataset" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

/** データセットを削除（派生ならパイプライン定義も削除） */
export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  const ok = await deleteDataset(id);
  if (ok && meta?.pipelineId) await deletePipelineDef(meta.pipelineId);
  if (ok) {
    // このデータセットを源泉とするオブジェクト化定義は孤児になるため連動削除する
    // （変換パイプラインの連鎖は他のデータセットに影響するため CI 検出に委ねる）
    const reg = await loadRegistry();
    for (const p of reg.pipelines)
      if (p.kind === "objectify" && p.source === id) await deletePipelineDef(p.id);
  }
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}
