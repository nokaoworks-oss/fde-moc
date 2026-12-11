import { NextResponse } from "next/server";
import {
  getDataset,
  getDatasetMeta,
  deleteDataset,
  dropView,
  replaceImportedRows,
  upsertRows,
  setFolder,
  renameDataset,
} from "@/lib/datasets/store";
import { errorResponse, withRoute } from "@/lib/api/with-validation";
import { parseTable, SUPPORTED_EXT, unsupportedMessage } from "@/lib/ingest/table";
import {
  matchColumns,
  applyOverrides,
  applyMapping,
  describeMismatch,
  typeViolations,
  describeViolations,
} from "@/lib/ingest/columns";
import { recomputeDataset } from "@/lib/datasets/transform";
import { deletePipelineDef, deleteViewDef, loadRegistry } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** データセットのメタ＋行を返す（?limit= で件数指定。既定200・上限10万）。 */
async function getRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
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
 *
 * 列の型は最初の取り込みで人が確定させている。ここでは **型を推定し直さず**、
 * 入ってくる値が確定した型に収まるかだけを見る（スキーマチェック）。
 * 収まらなければ 409。承知のうえで取り込むときは typeCheck=accept を送る。
 */
async function putRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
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
    return NextResponse.json({ error: unsupportedMessage(file.name) }, { status: 400 });

  const mode = String(form?.get("mode") ?? "replace");

  // 人が決めた列の対応（データセット列 → ファイル列）。画面の対応表から送られてくる。
  let overrides: Record<string, string> = {};
  const rawMapping = form?.get("mapping");
  if (typeof rawMapping === "string" && rawMapping.trim()) {
    try {
      const parsed: unknown = JSON.parse(rawMapping);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        overrides = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v ?? "")]),
        );
    } catch {
      return NextResponse.json({ error: "列の対応を読み取れませんでした" }, { status: 400 });
    }
  }

  let rows: Record<string, unknown>[];
  try {
    const table = parseTable(file.name, Buffer.from(await file.arrayBuffer()));
    const fileColumns = table.columns;
    // 列は名前で対応づける。順番で割り当てると、列が増減しただけで
    // 金額が摘要欄に入るような取り違えが黙って起きる。
    const target = meta.columns.map((c) => c.name);
    const match = applyOverrides(matchColumns(target, fileColumns), fileColumns, overrides);
    if (match.missing.length)
      return NextResponse.json(
        {
          error: `列が一致しません。${describeMismatch(match)}`,
          mismatch: {
            columns: target,
            fileColumns,
            pairs: match.pairs,
            missing: match.missing,
            extra: match.extra,
          },
        },
        { status: 409 },
      );
    rows = applyMapping(table.rows, match.pairs);
  } catch {
    return NextResponse.json({ error: "ファイルを解析できませんでした" }, { status: 422 });
  }

  // 確定したスキーマに収まるか。物理は VARCHAR なので、収まらない値でも
  // **エラーを出さずに入る** ―― 型だけが「数値」と言い続け、中身は文字列になる。
  // 直しには行かない。見せて、人に決めさせる（取り込むか、ファイルを直すか）。
  if (String(form?.get("typeCheck") ?? "") !== "accept") {
    const violations = typeViolations(meta.columns, rows);
    if (violations.length)
      return NextResponse.json(
        { error: `確定したスキーマに合いません。${describeViolations(violations)}`, violations },
        { status: 409 },
      );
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
    // 締めた期を含む差し替え・マージはここで 409 になる
    return errorResponse(e);
  }
}

/** データセットのメタ情報を部分更新する（name / folder）。 */
async function patchRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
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
async function deleteRoute(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);

  // ビューは表ではないので、`deleteDataset`（drop table）では落ちない。
  // 台帳の行だけ消えて、DuckDB の VIEW と定義が残る＝一覧から消えたのに実体は生きている。
  // **台帳を消す前に**落とすこと ―― `dropView` は台帳から引き当てるので、
  // 順序が逆だと引けず、VIEW だけ取り残される。
  if (meta?.viewId) {
    const dropped = await dropView(meta.viewId);
    if (dropped) await deleteViewDef(meta.viewId);
    return NextResponse.json({ ok: dropped }, { status: dropped ? 200 : 404 });
  }

  let ok: boolean;
  try {
    ok = await deleteDataset(id); // 締めた期を含むデータセットは消せない
  } catch (e) {
    return errorResponse(e);
  }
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

export const GET = withRoute(getRoute);

export const PUT = withRoute(putRoute);
export const DELETE = withRoute(deleteRoute);
export const PATCH = withRoute(patchRoute);
