import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getDatasetMeta,
  appendRows,
  deleteRow,
  keyValues,
} from "@/lib/datasets/store";
import { recomputeDataset } from "@/lib/datasets/transform";
import { unknownColumns } from "@/lib/ingest/columns";
import { updateRow, replaceGroup } from "@/lib/datasets/store";
import { withValidation, errorResponse, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postBody = z.object({
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))).min(1),
});

async function postRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  if (!meta) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json(
      { error: "派生データセットは編集できません（元データ側を更新してください）" },
      { status: 400 },
    );
  return withValidation(postBody, async (data) => {
    const unknown = unknownColumns(meta.columns.map((c) => c.name), data.rows);
    if (unknown.length)
      return NextResponse.json(
        { error: `「${unknown.join("」「")}」は ${meta.name} に無い列です（列を増やすことはできません）` },
        { status: 400 },
      );
    const key = meta.keyColumn ?? meta.columns[0]?.name;
    if (key) {
      const existing = await keyValues(id, key);
      const seen = new Set<string>();
      for (const row of data.rows) {
        const v = String(row[key] ?? "").trim();
        if (v === "")
          return NextResponse.json(
            { error: `主キー列「${key}」の値を入力してください` },
            { status: 400 },
          );
        if (existing.has(v) || seen.has(v))
          return NextResponse.json(
            { error: `主キー「${key}」の値 "${v}" は既に存在します（重複は追加できません）` },
            { status: 409 },
          );
        seen.add(v);
      }
    }

    try {
      const updated = await appendRows(id, data.rows);
      const recomputed = await recomputeDataset(id);
      return NextResponse.json({ ok: true, rowCount: updated?.rowCount, recomputed });
    } catch (e) {
      return errorResponse(e);
    }
  })(req);
}

async function deleteRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  if (!meta) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json({ error: "派生データセットは編集できません" }, { status: 400 });
  const url = new URL(req.url);
  const rowid = Number(url.searchParams.get("rowid"));
  if (!Number.isFinite(rowid))
    return NextResponse.json({ error: "rowid required" }, { status: 400 });
  const revision = url.searchParams.get("revision") ?? undefined;

  try {
    await deleteRow(id, rowid, revision);
    const recomputed = await recomputeDataset(id);
    return NextResponse.json({ ok: true, recomputed });
  } catch (e) {
    return errorResponse(e);
  }
}

async function patchRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  if (!meta) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json({ error: "派生データセットは編集できません" }, { status: 400 });

  const body = (await req.json().catch(() => null)) as
    | {
        rowid?: number;
        values?: Record<string, unknown>;
        column?: string;
        value?: string;
        rows?: Record<string, unknown>[];
        revision?: string;
      }
    | null;
  if (!body) return NextResponse.json({ error: "invalid input" }, { status: 400 });

  const given = [
    ...(body.values ? [body.values] : []),
    ...(Array.isArray(body.rows) ? body.rows : []),
  ];
  const unknown = unknownColumns(meta.columns.map((c) => c.name), given);
  if (unknown.length)
    return NextResponse.json(
      { error: `「${unknown.join("」「")}」は ${meta.name} に無い列です（列を増やすことはできません）` },
      { status: 400 },
    );

  try {
    if (typeof body.rowid === "number" && body.values) {
      const r = await updateRow(id, body.rowid, body.values, body.revision);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
      return NextResponse.json({ ok: true, recomputed: await recomputeDataset(id) });
    }
    if (body.column && body.value !== undefined && Array.isArray(body.rows)) {
      const r = await replaceGroup(id, body.column, body.value, body.rows, body.revision);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
      return NextResponse.json({
        ok: true, removed: r.removed, added: r.added,
        recomputed: await recomputeDataset(id),
      });
    }
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  } catch (e) {
    return errorResponse(e);
  }
}

export const POST = withRoute(postRoute);
export const DELETE = withRoute(deleteRoute);
export const PATCH = withRoute(patchRoute);
