import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { listSampleFiles, inspectFile } from "@/lib/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 取込画面のデータ: パイプライン（＋ソース列・プレビュー・件数）、ファイル一覧、
 * オブジェクト定義（マッピング先の属性・リンク）を返す。すべて定義駆動。
 */
export async function GET() {
  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);

  const pipelines = reg.pipelines.map((p) => {
    let columns: string[] = [];
    let rowCount = 0;
    let preview: Record<string, unknown>[] = [];
    let fileFound = false;
    try {
      const ins = inspectFile(p.source.file, p.source.sheet);
      columns = ins.columns;
      rowCount = ins.rowCount;
      preview = ins.rows;
      fileFound = true;
    } catch {
      fileFound = false;
    }
    return {
      ...p,
      targetLabel: idx[p.target]?.label ?? p.target,
      fileFound,
      columns,
      rowCount,
      preview,
    };
  });

  return NextResponse.json({
    pipelines,
    objects: reg.objects.map((o) => ({
      type: o.type,
      label: o.label,
      attributes: o.attributes.map((a) => ({ name: a.name, label: a.label })),
      links: o.links.map((l) => ({ name: l.name, label: l.label, to: l.to })),
    })),
    files: listSampleFiles().map((f) => {
      let columns: string[] = [];
      let sheets: string[] = [];
      try {
        const ins = inspectFile(f);
        columns = ins.columns;
        sheets = ins.sheets;
      } catch {
        /* unreadable */
      }
      return {
        file: f,
        usedBy: reg.pipelines.find((p) => p.source.file === f)?.id ?? null,
        columns,
        sheets,
      };
    }),
  });
}
