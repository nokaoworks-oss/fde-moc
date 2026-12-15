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
  name: z.string().min(1),
  mode: z.enum(["replace", "append", "merge"]).default("replace"),
  confirmReplace: z.boolean().optional(),
  columns: z
    .array(z.object({ name: z.string().min(1), type: attributeType }))
    .optional(),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))).min(1),
});

function columnNames(rows: readonly Record<string, unknown>[]): string[] {
  const names: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!names.includes(k)) names.push(k);
  return names;
}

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
      const match = matchColumns(existing.columns.map((c) => c.name), columnNames(rows));
      if (match.missing.length)
        return NextResponse.json(
          { error: `項目が「${name}」の列と一致しません。${describeMismatch(match)}` },
          { status: 409 },
        );
      const mapped = applyMapping(rows, match.pairs);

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

    const inferred = columnNames(rows).map((n) => ({
      name: n,
      type: inferColumnType(rows.map((r) => r[n])),
      compatibleTypes: inferCompatibleTypes(rows.map((r) => r[n])),
    }));
    const columns = data.columns ?? inferred.map((c) => ({ name: c.name, type: c.type }));
    const meta = await registerDataset({ name, columns, rows });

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
    return errorResponse(e);
  }
});
