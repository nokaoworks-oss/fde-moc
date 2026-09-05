import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getDataset,
  getDatasetMeta,
  appendRows,
  keyValues,
  deleteRowsByKey,
  DuplicateKeyError,
} from "@/lib/datasets/store";
import { recomputeDataset } from "@/lib/datasets/transform";
import { withValidation, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  /** 追記元（通常はパイプラインで計算した派生データセット）。 */
  source: z.string().min(1),
  /** 事前確認だけして書き込まない（件数と主キー重複を返す）。 */
  dryRun: z.boolean().default(false),
  /**
   * append   … 既に確定済みの主キーは触らない（既定・冪等）
   * reconcile… 確定済みの行を捨てて計算結果で入れ直す（上流が変わったときのやり直し）
   */
  mode: z.enum(["append", "reconcile"]).default("append"),
});

const MAX_ROWS = 100_000;

/**
 * 派生データセットの計算結果を、取込元データセットへ「確定」として追記する。
 *
 * パイプラインは読み取り専用（元データ→派生）なので、計算結果を業務データとして
 * 残すにはこの一方向の書き戻しが要る。会計の年次繰越（当期末残高→翌期首の振替仕訳）が
 * 典型だが、機構自体は業務非依存: スナップショット確定・締め処理などにも使える。
 *
 * 列は名前で対応づけ、追記先に無い列は捨てる。主キー重複は追記しない（冪等）。
 */
async function postRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const target = await getDatasetMeta(id);
  if (!target) return NextResponse.json({ error: "追記先が見つかりません" }, { status: 404 });
  if (target.pipelineId !== undefined)
    return NextResponse.json(
      { error: "派生データセットには追記できません（取込元を指定してください）" },
      { status: 400 },
    );

  return withValidation(body, async (data) => {
    if (data.source === id)
      return NextResponse.json({ error: "同じデータセットは指定できません" }, { status: 400 });
    const src = await getDataset(data.source, MAX_ROWS);
    if (!src) return NextResponse.json({ error: "追記元が見つかりません" }, { status: 404 });

    const cols = target.columns.map((c) => c.name);
    const srcCols = new Set(src.meta.columns.map((c) => c.name));
    const missing = cols.filter((c) => !srcCols.has(c));

    const key = target.keyColumn ?? cols[0];
    const existing = key ? await keyValues(id, key) : new Set<string>();
    const seen = new Set<string>();
    const rows: Record<string, unknown>[] = [];
    const skipped: string[] = [];
    const replaced: string[] = [];
    for (const r of src.rows) {
      const row: Record<string, unknown> = {};
      for (const c of cols) row[c] = r[c] ?? "";
      const k = key ? String(row[key] ?? "").trim() : "";
      if (key) {
        if (k === "") continue; // 主キーが空の行は取り込まない
        if (seen.has(k)) { skipped.push(k); continue; }
        if (existing.has(k)) {
          // やり直しでは確定済みの行を捨てて入れ直す（追記のままだと古い値が残る）
          if (data.mode !== "reconcile") { skipped.push(k); continue; }
          replaced.push(k);
        }
        seen.add(k);
      }
      rows.push(row);
    }

    const summary = {
      target: target.name, source: src.meta.name, mode: data.mode,
      appendable: rows.length, skippedDuplicates: skipped.length,
      replaced: replaced.length,
      missingColumns: missing,
    };
    if (data.dryRun) return NextResponse.json({ ok: true, dryRun: true, ...summary });
    if (rows.length === 0)
      return NextResponse.json({ error: "追記できる行がありません", ...summary }, { status: 409 });

    try {
      if (key && replaced.length) await deleteRowsByKey(id, key, replaced);
      const updated = await appendRows(id, rows);
      const recomputed = await recomputeDataset(id);
      return NextResponse.json({ ok: true, ...summary, rowCount: updated?.rowCount, recomputed });
    } catch (e) {
      if (e instanceof DuplicateKeyError)
        return NextResponse.json({ error: e.message }, { status: 409 });
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "追記に失敗しました" },
        { status: 422 },
      );
    }
  })(req);
}

export const POST = withRoute(postRoute);
