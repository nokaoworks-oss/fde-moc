import { NextResponse } from "next/server";
import { z } from "zod";
import { attributeType } from "@/lib/ontology/schema";
import {
  listDatasets,
  registerDataset,
  replaceImportedRows,
  appendRows,
  DuplicateKeyError,
} from "@/lib/datasets/store";
import { inferColumnType } from "@/lib/ingest/table";
import { recomputeDataset } from "@/lib/datasets/transform";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  name: z.string().min(1), // データセット名（同名があればそれを更新）
  mode: z.enum(["replace", "append"]).default("replace"),
  columns: z
    .array(z.object({ name: z.string().min(1), type: attributeType }))
    .optional(), // 新規作成時のみ有効。省略時は rows から推定
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))).min(1),
});

/**
 * API連携取込: 外部システムからの JSON 行を受信してデータセット化する。
 * 同名の取込元データセットがあれば差し替え/追記して依存を連鎖再計算、無ければ新規作成。
 * （認証はデモでは省略。プロダクションではAPIキー等をこの入口に付ける）
 */
export const POST = withValidation(body, async (data) => {
  const { name, mode, rows } = data;
  const existing = (await listDatasets()).find((d) => d.name === name);
  try {
    if (existing) {
      if (existing.pipelineId !== undefined)
        return NextResponse.json(
          { error: "同名の派生データセットがあります（取込先にできません）" },
          { status: 400 },
        );
      if (mode === "append") await appendRows(existing.id, rows);
      else await replaceImportedRows(existing.id, rows);
      const recomputed = await recomputeDataset(existing.id);
      return NextResponse.json({ ok: true, dataset: existing.id, mode, recomputed });
    }

    // 新規: 列は指定 or 行から推定（キーの和集合、値から型推定）
    const columns =
      data.columns ??
      (() => {
        const names: string[] = [];
        for (const r of rows) for (const k of Object.keys(r)) if (!names.includes(k)) names.push(k);
        return names.map((n) => ({
          name: n,
          type: inferColumnType(rows.map((r) => r[n])),
        }));
      })();
    const meta = await registerDataset({ name, columns, rows });
    return NextResponse.json({ ok: true, dataset: meta.id, created: true });
  } catch (e) {
    // 主キー重複（取込データ内・既存との衝突・派生出力）は取込を拒否
    if (e instanceof DuplicateKeyError)
      return NextResponse.json({ error: e.message }, { status: 409 });
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "取込に失敗しました" },
      { status: 422 },
    );
  }
});
