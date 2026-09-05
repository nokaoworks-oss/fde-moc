import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { referencedIds } from "@/lib/datasets/transform";
import { referencedDatasetsOfGraph } from "@/lib/datasets/pipeline-graph";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type LineageNode = {
  id: string;
  label: string;
  kind: "dataset" | "derived" | "pipeline" | "object" | "dashboard" | "app";
  depth: number;
};
export type LineageEdge = { id: string; from: string; to: string; label?: string };

async function getRoute() {
  const [reg, datasets] = await Promise.all([loadRegistry(), listDatasets()]);

  const nodes: LineageNode[] = [];
  const edges: LineageEdge[] = [];
  const seen = new Set<string>();
  const add = (n: LineageNode) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    nodes.push(n);
  };

  // --- データセットの依存深さ ---
  const depsOf = new Map<string, string[]>();
  const derivEdges: { output: string; inputs: string[]; id: string; label: string }[] = [];
  for (const p of reg.pipelines) {
    if (p.kind === "transform") {
      const inputs = referencedIds(p.spec);
      depsOf.set(p.output.dataset, inputs);
      derivEdges.push({ output: p.output.dataset, inputs, id: p.id, label: p.label });
    } else if (p.kind === "graph") {
      const inputs = referencedDatasetsOfGraph(p.graph);
      depsOf.set(p.output.dataset, inputs);
      derivEdges.push({ output: p.output.dataset, inputs, id: p.id, label: p.label });
    } else if (p.kind === "steps") {
      const inputs = [
        p.source,
        ...p.steps.flatMap((s) => (s.op === "join" || s.op === "union" ? [s.dataset] : [])),
      ];
      depsOf.set(p.output.dataset, inputs);
      derivEdges.push({ output: p.output.dataset, inputs, id: p.id, label: p.label });
    }
  }
  const depth = new Map<string, number>();
  const calcDepth = (id: string, guard = 0): number => {
    if (depth.has(id)) return depth.get(id) as number;
    if (guard > 20) return 0;
    const deps = depsOf.get(id);
    const d = !deps || deps.length === 0 ? 0 : Math.max(...deps.map((x) => calcDepth(x, guard + 1))) + 1;
    depth.set(id, d);
    return d;
  };
  for (const d of datasets) calcDepth(d.id);
  const maxDsDepth = Math.max(0, ...datasets.map((d) => depth.get(d.id) ?? 0));

  // データセットノード（depth 0 ~ maxDsDepth を 偶数列に配置、奇数列はパイプライン用）
  for (const d of datasets)
    add({
      id: `ds:${d.id}`,
      label: d.name,
      kind: d.pipelineId ? "derived" : "dataset",
      depth: (depth.get(d.id) ?? 0) * 2,
    });

  // 派生パイプライン → ノードとして挿入（入力DSと出力DSの間）
  for (const p of derivEdges) {
    const outDepth = (depth.get(p.output) ?? 1) * 2;
    const plDepth = outDepth - 1;
    add({ id: `pl:${p.id}`, label: p.label, kind: "pipeline", depth: plDepth });
    for (const ref of p.inputs) {
      if (seen.has(`ds:${ref}`))
        edges.push({ id: `e:pl:${p.id}:${ref}`, from: `ds:${ref}`, to: `pl:${p.id}` });
    }
    if (seen.has(`ds:${p.output}`))
      edges.push({ id: `e:pl:${p.id}:out`, from: `pl:${p.id}`, to: `ds:${p.output}` });
  }

  // --- オントロジー ---
  const objDepth = maxDsDepth * 2 + 2;
  for (const o of reg.objects) add({ id: `obj:${o.type}`, label: o.label, kind: "object", depth: objDepth });

  // オブジェクト化パイプライン → ノードとして挿入（DS とオントロジーの間）
  const objPlDepth = objDepth - 1;
  for (const p of reg.pipelines) {
    if (p.kind !== "objectify") continue;
    add({ id: `pl:${p.id}`, label: p.label, kind: "pipeline", depth: objPlDepth });
    if (seen.has(`ds:${p.source}`))
      edges.push({ id: `e:pl:${p.id}:src`, from: `ds:${p.source}`, to: `pl:${p.id}` });
    if (seen.has(`obj:${p.target}`))
      edges.push({ id: `e:pl:${p.id}:tgt`, from: `pl:${p.id}`, to: `obj:${p.target}` });
  }

  // オブジェクト間リンク
  for (const o of reg.objects)
    for (const l of o.links)
      if (seen.has(`obj:${l.to}`))
        edges.push({ id: `lk:${o.type}:${l.name}`, from: `obj:${o.type}`, to: `obj:${l.to}` });

  // --- 利用側（ダッシュボード / 業務アプリ部品） ---
  const useDepth = objDepth + 1;
  for (const d of reg.dashboards) {
    add({ id: `dash:${d.id}`, label: d.title, kind: "dashboard", depth: useDepth });
    for (const t of [...new Set(d.tiles.map((t) => t.object))].map((object) => ({ object })))
      if (seen.has(`obj:${t.object}`))
        edges.push({ id: `e:dash:${d.id}:${t.object}`, from: `obj:${t.object}`, to: `dash:${d.id}` });
  }
  for (const a of reg.actions) {
    add({ id: `app:a:${a.id}`, label: `${a.label}（アクション）`, kind: "app", depth: useDepth });
    if (seen.has(`obj:${a.object}`))
      edges.push({ id: `e:a:${a.id}`, from: `obj:${a.object}`, to: `app:a:${a.id}` });
  }
  for (const f of reg.flows) {
    add({ id: `app:f:${f.id}`, label: `${f.label}（フロー）`, kind: "app", depth: useDepth });
    if (seen.has(`obj:${f.object}`))
      edges.push({ id: `e:f:${f.id}`, from: `obj:${f.object}`, to: `app:f:${f.id}` });
  }
  for (const doc of reg.documents) {
    add({ id: `app:d:${doc.id}`, label: `${doc.label}（帳票）`, kind: "app", depth: useDepth });
    if (seen.has(`obj:${doc.object}`))
      edges.push({ id: `e:d:${doc.id}`, from: `obj:${doc.object}`, to: `app:d:${doc.id}` });
  }

  return NextResponse.json({ nodes, edges });
}

export const GET = withRoute(getRoute);
