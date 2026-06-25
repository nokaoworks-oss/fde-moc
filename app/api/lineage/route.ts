import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Data Lineage: ソースファイル→（パイプライン）→オブジェクト の流れと、
 * オブジェクト間のリンク関係を、ノード/エッジで返す（React Flow 用）。
 */
export async function GET() {
  const reg = await loadRegistry();

  const nodes: { id: string; label: string; kind: "source" | "object" }[] = [];
  const edges: { id: string; from: string; to: string; label?: string }[] = [];
  const seen = new Set<string>();
  const add = (id: string, label: string, kind: "source" | "object") => {
    if (seen.has(id)) return;
    seen.add(id);
    nodes.push({ id, label, kind });
  };

  // ソース→オブジェクト（パイプライン由来）
  for (const pl of reg.pipelines) {
    const srcId = `src:${pl.source.file}`;
    const objId = `obj:${pl.target}`;
    const objLabel =
      reg.objects.find((o) => o.type === pl.target)?.label ?? pl.target;
    add(srcId, pl.source.file, "source");
    add(objId, objLabel, "object");
    edges.push({ id: `e:${pl.id}`, from: srcId, to: objId, label: pl.label });
  }

  // オブジェクト間（リンク定義由来）
  for (const o of reg.objects) {
    for (const l of o.links) {
      const from = `obj:${o.type}`;
      const to = `obj:${l.to}`;
      if (seen.has(from) && seen.has(to)) {
        edges.push({ id: `l:${o.type}:${l.name}`, from, to, label: l.label });
      }
    }
  }

  return NextResponse.json({ nodes, edges });
}
