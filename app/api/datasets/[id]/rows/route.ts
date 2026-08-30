import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getDatasetMeta,
  appendRows,
  deleteRow,
  keyValues,
  DuplicateKeyError,
} from "@/lib/datasets/store";
import { recomputeDataset } from "@/lib/datasets/transform";
import { updateRow, replaceGroup } from "@/lib/datasets/store";
import { withValidation } from "@/lib/api/with-validation";
import { loadRegistry } from "@/lib/defs/loader";
import { lockFor, lockedRows, lockMessage } from "@/lib/datasets/locks";
import { getDataset } from "@/lib/datasets/store";

/** 締めた期間を守る。触れる行が 1 つでもロック内なら操作ごと拒否する。 */
async function rejectIfLocked(
  datasetId: string,
  rows: (Record<string, unknown> | null | undefined)[],
): Promise<NextResponse | null> {
  const lock = lockFor(await loadRegistry(), datasetId);
  if (!lock || lockedRows(lock, rows).length === 0) return null;
  return NextResponse.json({ error: lockMessage(lock), locked: true }, { status: 409 });
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postBody = z.object({
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))).min(1),
});

/** 行の手入力追加（取込元のみ）。追加後、依存する派生・オントロジーを連鎖再計算。 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  if (!meta) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json(
      { error: "派生データセットは編集できません（元データ側を更新してください）" },
      { status: 400 },
    );
  return withValidation(postBody, async (data) => {
    // 主キーチェック: 主キー列の値が空・既存と重複・バッチ内で重複なら追加を拒否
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

    const denied = await rejectIfLocked(id, data.rows);
    if (denied) return denied;

    try {
      const updated = await appendRows(id, data.rows);
      const recomputed = await recomputeDataset(id); // 下流の派生も主キー検証される
      return NextResponse.json({ ok: true, rowCount: updated?.rowCount, recomputed });
    } catch (e) {
      if (e instanceof DuplicateKeyError)
        return NextResponse.json({ error: e.message }, { status: 409 });
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "追加に失敗しました" },
        { status: 422 },
      );
    }
  })(req);
}

/** 行の削除（?rowid=N）。削除後、依存を連鎖再計算。 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  if (!meta) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json({ error: "派生データセットは編集できません" }, { status: 400 });
  const rowid = Number(new URL(req.url).searchParams.get("rowid"));
  if (!Number.isFinite(rowid))
    return NextResponse.json({ error: "rowid required" }, { status: 400 });

  const target = (await getDataset(id, 100_000))?.rows.find((x) => x.__rowid === rowid);
  const denied = await rejectIfLocked(id, [target]);
  if (denied) return denied;

  await deleteRow(id, rowid);
  const recomputed = await recomputeDataset(id);
  return NextResponse.json({ ok: true, recomputed });
}

/**
 * 行の訂正。
 *  - { rowid, values }        … 1 行を書き換える
 *  - { column, value, rows }  … その列の値が一致する行のまとまりを丸ごと差し替える
 *                               （伝票 1 枚＝複数行の訂正。明細の増減も表せる）
 * どちらも変更前後が履歴に残る。
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getDatasetMeta(id);
  if (!meta) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json({ error: "派生データセットは編集できません" }, { status: 400 });

  const body = (await req.json().catch(() => null)) as
    | { rowid?: number; values?: Record<string, unknown>; column?: string; value?: string; rows?: Record<string, unknown>[] }
    | null;
  if (!body) return NextResponse.json({ error: "invalid input" }, { status: 400 });

  try {
    if (typeof body.rowid === "number" && body.values) {
      const current = (await getDataset(id, 100_000))?.rows.find((x) => x.__rowid === body.rowid);
      const denied = await rejectIfLocked(id, [current, { ...current, ...body.values }]);
      if (denied) return denied;
      const r = await updateRow(id, body.rowid, body.values);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
      return NextResponse.json({ ok: true, recomputed: await recomputeDataset(id) });
    }
    if (body.column && body.value !== undefined && Array.isArray(body.rows)) {
      const col = body.column;
      const before = (await getDataset(id, 100_000))?.rows.filter(
        (x) => String(x[col] ?? "").trim() === body.value,
      );
      const denied = await rejectIfLocked(id, [...(before ?? []), ...body.rows]);
      if (denied) return denied;
      const r = await replaceGroup(id, body.column, body.value, body.rows);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
      return NextResponse.json({
        ok: true, removed: r.removed, added: r.added,
        recomputed: await recomputeDataset(id),
      });
    }
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "訂正に失敗しました" },
      { status: 422 },
    );
  }
}
