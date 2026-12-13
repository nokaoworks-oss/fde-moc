import { NextResponse } from "next/server";
import { z } from "zod";
import { attributeType } from "@/lib/ontology/schema";
import {
  listDatasets,
  registerDataset,
  replaceImportedRows,
  appendRows,
  upsertRows,
} from "@/lib/datasets/store";
import { inferColumnType, inferCompatibleTypes } from "@/lib/ingest/table";
import {
  applyMapping,
  describeMismatch,
  describeViolations,
  matchColumns,
  typeViolations,
} from "@/lib/ingest/columns";
import { tableDoubts } from "@/lib/ingest/doubts";
import { recomputeDataset } from "@/lib/datasets/transform";
import { createIssueOnce } from "@/lib/issues/store";
import { replaceWarningFor } from "@/lib/apps/entry-guard";
import { withValidation, errorResponse } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  name: z.string().min(1), // データセット名（同名があればそれを更新）
  // 書き込み方は画面と同じ 3 つ（呼び名と説明は `lib/datasets/write-modes.ts`）。
  // ここだけ 2 つにすると、同じ外部データを画面から入れたか API から入れたかで
  // 結果が変わる。
  mode: z.enum(["replace", "append", "merge"]).default("replace"),
  /** 登録アプリの入力先への全置換を、人が確認済みとして続ける（既定では止めて確認を求める）。 */
  confirmReplace: z.boolean().optional(),
  columns: z
    .array(z.object({ name: z.string().min(1), type: attributeType }))
    .optional(), // 新規作成時のみ有効。省略時は rows から推定
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))).min(1),
});

/** 行のキーの和集合（先に現れた順）。 */
function columnNames(rows: readonly Record<string, unknown>[]): string[] {
  const names: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!names.includes(k)) names.push(k);
  return names;
}

/**
 * API連携取込: 外部システムからの JSON 行を受信してデータセット化する。
 * 同名の取込元データセットがあれば差し替え/追記して依存を連鎖再計算、無ければ新規作成。
 * （認証はデモでは省略。プロダクションではAPIキー等をこの入口に付ける）
 *
 * **ここには人がいない。** 画面の取り込みは型に疑義があれば人に決めさせるが、
 * この経路は聞く相手がいないので、代わりに次の形にする:
 *   初回 —— 受け取った内容から型を決める。根拠が弱い列があれば issue で知らせる
 *   以降 —— 確定した型に収まらない値は受け取らない（409）。やはり issue で知らせる
 * 相手は 409 を読み捨てるかもしれないので、**人の側にも必ず残す**。
 * 同じ件が何度来ても issue は 1 本（createIssueOnce）。
 */
export const POST = withValidation(body, async (data) => {
  const { name, mode, rows } = data;
  const existing = (await listDatasets()).find((d) => d.name === name);
  try {
    if (existing && mode === "replace" && !data.confirmReplace) {
      const warning = await replaceWarningFor(existing.id);
      if (warning) return NextResponse.json({ error: warning, needsConfirm: true }, { status: 409 });
    }
    if (existing) {
      if (existing.pipelineId !== undefined)
        return NextResponse.json(
          { error: "同名の派生データセットがあります（取込先にできません）" },
          { status: 400 },
        );
      // 送られてきた項目名が既存の列を満たしているか。満たさないなら受け取らない
      // ―― 足りない列を空欄で埋めて成功を返すと、欠けたことが誰にも分からなくなる。
      const match = matchColumns(existing.columns.map((c) => c.name), columnNames(rows));
      if (match.missing.length)
        return NextResponse.json(
          { error: `項目が「${name}」の列と一致しません。${describeMismatch(match)}` },
          { status: 409 },
        );
      const mapped = applyMapping(rows, match.pairs);

      // 確定したスキーマに収まるか。物理は VARCHAR なので、収まらない値でも
      // エラーを出さずに入る ―― 型だけが「数値」と言い続け、中身は文字列になる。
      const violations = typeViolations(existing.columns, mapped);
      if (violations.length) {
        const detail = describeViolations(violations);
        await createIssueOnce({
          title: `API連携の取り込みがスキーマに合いません: ${name}（${violations.map((v) => v.column).join("、")}）`,
          body:
            `${detail}。\n\n` +
            "列の型は最初の取り込みで確定しています。受け取りは拒否しました（409）ので、" +
            "送信元を直すか、データ取り込みの画面から人が判断して取り込んでください。",
          target: `dataset:${existing.id}`,
        });
        return NextResponse.json(
          { error: `確定したスキーマに合いません。${detail}`, violations },
          { status: 409 },
        );
      }

      if (mode === "append") await appendRows(existing.id, mapped);
      else if (mode === "merge") await upsertRows(existing.id, mapped);
      else await replaceImportedRows(existing.id, mapped);
      const recomputed = await recomputeDataset(existing.id);
      return NextResponse.json({ ok: true, dataset: existing.id, mode, recomputed });
    }

    // 新規: 列は指定 or 行から推定（キーの和集合、値から型推定）
    const inferred = columnNames(rows).map((n) => ({
      name: n,
      type: inferColumnType(rows.map((r) => r[n])),
      compatibleTypes: inferCompatibleTypes(rows.map((r) => r[n])),
    }));
    const columns = data.columns ?? inferred.map((c) => ({ name: c.name, type: c.type }));
    const meta = await registerDataset({ name, columns, rows });

    // 推定した型のうち根拠が弱いもの。ここで聞く相手はいないので、決めたうえで知らせる。
    // 送信元が型を宣言してきたときは言わない（人が画面で選んだのと同じ扱い）。
    const doubts = data.columns ? [] : tableDoubts({ rows }, inferred);
    if (doubts.length)
      await createIssueOnce({
        title: `API連携で作ったデータセットの型を確認してください: ${name}（${doubts.map((d) => d.column).join("、")}）`,
        body:
          doubts.map((d) => `- ${d.column}: ${d.message}${d.examples.length ? `（例: ${d.examples.join("、")}）` : ""}\n  ${d.hint}`).join("\n") +
          "\n\n列の型はここで確定しました。変えるには取り込み直すか、パイプラインの型変換で別のデータセットにしてください。",
        target: `dataset:${meta.id}`,
      });

    return NextResponse.json({
      ok: true,
      dataset: meta.id,
      created: true,
      doubts: doubts.map((d) => ({ column: d.column, reason: d.reason, message: d.message })),
    });
  } catch (e) {
    // 主キー重複・締めた期への書き込みは取込を拒否（409）
    return errorResponse(e);
  }
});
