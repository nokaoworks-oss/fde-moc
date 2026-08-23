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
import { withValidation } from "@/lib/api/with-validation";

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

  await deleteRow(id, rowid);
  const recomputed = await recomputeDataset(id);
  return NextResponse.json({ ok: true, recomputed });
}
