import { NextResponse } from "next/server";
import {
  getDataset,
  getDatasetMeta,
  deleteDataset,

  replaceImportedRows,
  upsertRows,
  appendRows,
  setFolder,
  renameDataset,
} from "@/lib/datasets/store";
import { errorResponse, withRoute } from "@/lib/api/with-validation";
import { parseTable, SUPPORTED_EXT, unsupportedMessage } from "@/lib/ingest/table";
import { isWriteMode } from "@/lib/datasets/write-modes";
import { replaceWarningFor } from "@/lib/apps/entry-guard";
import {
  matchColumns,
  applyOverrides,
  applyMapping,
  describeMismatch,
  typeViolations,
  describeViolations,
} from "@/lib/ingest/columns";
import { recomputeDataset } from "@/lib/datasets/transform";
import { deletePipelineDef, loadRegistry } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const raw = Number(new URL(req.url).searchParams.get("limit"));
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 100_000) : 200;
  const ds = await getDataset(id, limit);
  if (!ds) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(ds);
}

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
  if (!isWriteMode(mode))
    return NextResponse.json({ error: `不明な書き込み方: ${mode}` }, { status: 400 });

  if (mode === "replace" && form?.get("confirmReplace") !== "1") {
    const warning = await replaceWarningFor(id);
    if (warning) return NextResponse.json({ error: warning, needsConfirm: true }, { status: 409 });
  }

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
    if (mode === "append") {
      const result = await appendRows(id, rows);
      if (!result) return NextResponse.json({ error: "not found" }, { status: 404 });
      const recomputed = await recomputeDataset(id);
      return NextResponse.json({ ok: true, rowCount: result.rowCount, recomputed });
    }
    await replaceImportedRows(id, rows);
    const recomputed = await recomputeDataset(id);
    return NextResponse.json({ ok: true, rowCount: rows.length, recomputed });
  } catch (e) {
    return errorResponse(e);
  }
}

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

async function deleteRoute(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);

  let ok: boolean;
  try {
    ok = await deleteDataset(id);
  } catch (e) {
    return errorResponse(e);
  }
  if (ok && meta?.pipelineId) await deletePipelineDef(meta.pipelineId);
  if (ok) {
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
