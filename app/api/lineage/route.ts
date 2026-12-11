import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { listBuilds } from "@/lib/builds/store";
import { listIssues } from "@/lib/issues/store";
import { currentBranch } from "@/lib/branches/context";
import { pipelineLogicHash } from "@/lib/datasets/logic-hash";
import { outOfDate } from "@/lib/lineage/freshness";
import { datasetDeps } from "@/lib/lineage/deps";
import type { LineageEdge, LineageNode, LineageState } from "@/lib/lineage/types";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


const BLANK: LineageState = { build: "never", outOfDate: { data: null, logic: false }, openIssues: 0 };

async function getRoute() {
  const [reg, datasets, builds, issues, branch] = await Promise.all([
    loadRegistry(),
    listDatasets(),
    listBuilds(200),
    listIssues(),
    currentBranch(),
  ]);

  // --- ビルド履歴（選択中のブランチのものだけ見る） ---
  const lastBuild = new Map<string, { status: string; at: string; ms: number }>();
  for (const b of builds) {
    if (b.branch !== branch) continue;
    for (const d of b.datasets) {
      const prev = lastBuild.get(d.id);
      if (!prev || d.startedAt > prev.at)
        lastBuild.set(d.id, { status: d.status, at: d.startedAt, ms: d.ms });
    }
  }

  // --- 未解決 Issue（ノードIDそのまま、または接頭辞なしのIDで照合する） ---
  const openIssues = new Map<string, number>();
  for (const i of issues) {
    if (i.status !== "open" || !i.target) continue;
    openIssues.set(i.target, (openIssues.get(i.target) ?? 0) + 1);
  }
  const issuesFor = (nodeId: string): number => {
    const bare = nodeId.slice(nodeId.indexOf(":") + 1);
    return (openIssues.get(nodeId) ?? 0) + (nodeId === bare ? 0 : (openIssues.get(bare) ?? 0));
  };

  const nodes: LineageNode[] = [];
  const edges: LineageEdge[] = [];
  const seen = new Set<string>();
  const states = new Map<string, LineageState>();
  const add = (n: Omit<LineageNode, "state">) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    nodes.push({ ...n, state: states.get(n.id) ?? { ...BLANK, openIssues: issuesFor(n.id) } });
  };

  // --- データセットの依存深さ ---
  // 依存の作り方はスケジュールと共通（lib/lineage/deps）。別々に組むと判定が食い違う。
  const depsOf = datasetDeps(reg.pipelines);
  const derivEdges: { output: string; inputs: string[]; id: string; label: string }[] = [];
  for (const p of reg.pipelines) {
    if (p.kind !== "transform" && p.kind !== "graph") continue;
    const inputs = depsOf.get(p.output.dataset);
    if (inputs) derivEdges.push({ output: p.output.dataset, inputs, id: p.id, label: p.label });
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

  // --- データセットごとの状態 ---
  const updatedAt = new Map(datasets.map((d) => [d.id, d.updatedAt]));
  const hashOfOutput = new Map<string, string>();
  for (const p of reg.pipelines)
    if (p.kind === "transform" || p.kind === "graph")
      hashOfOutput.set(p.output.dataset, pipelineLogicHash(p));

  for (const d of datasets) {
    const b = lastBuild.get(d.id);
    const want = hashOfOutput.get(d.id);
    states.set(`ds:${d.id}`, {
      build: b ? (b.status as LineageState["build"]) : "never",
      lastBuiltAt: b?.status === "succeeded" ? b.at : undefined,
      buildMs: b?.status === "succeeded" ? b.ms : undefined,
      outOfDate: {
        data: outOfDate(d.id, updatedAt, depsOf),
        // 指紋を控えていないものは「分からない」であって「古い」ではない。
        // 分からないものを赤くすると、色が信用されなくなる。
        logic: d.logicHash !== undefined && want !== undefined && d.logicHash !== want,
      },
      openIssues: issuesFor(`ds:${d.id}`),
      rowCount: d.rowCount,
      columns: d.columns.map((c) => c.name),
    });
  }

  // データセットノード（depth 0 ~ maxDsDepth を 偶数列に配置、奇数列はパイプライン用）
  for (const d of datasets)
    add({
      id: `ds:${d.id}`,
      label: d.name,
      kind: d.pipelineId ? "derived" : "dataset",
      depth: (depth.get(d.id) ?? 0) * 2,
    });

  /**
   * パイプラインノードの状態。
   * 派生パイプラインは出力データセットの結果を、オブジェクト化はビルドが
   * パイプラインIDで記録しているのでそれを使う。
   * （Foundry はパイプラインをノードにしないが、こちらは描いているので状態も要る）
   */
  const pipelineState = (pipeId: string, outputDataset?: string): LineageState => {
    const b = lastBuild.get(pipeId) ?? (outputDataset ? lastBuild.get(outputDataset) : undefined);
    return {
      build: b ? (b.status as LineageState["build"]) : "never",
      lastBuiltAt: b?.status === "succeeded" ? b.at : undefined,
      buildMs: b?.status === "succeeded" ? b.ms : undefined,
      outOfDate: { data: null, logic: false },
      openIssues: issuesFor(`pl:${pipeId}`),
    };
  };
  for (const p of derivEdges) states.set(`pl:${p.id}`, pipelineState(p.id, p.output));
  for (const p of reg.pipelines)
    if (p.kind === "objectify") states.set(`pl:${p.id}`, pipelineState(p.id));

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

  // オブジェクト間リンク（型どうしの関連）はここには描かない。
  // 来歴の列は「作られる順番」で、辺はすべて左から右へ流れる。型どうしの関連は
  // 作られる順番ではないので同じ列の中を結ぶことになり、右へ出て左へ戻る輪になる。
  // 向きが 1 本だけ逆に見えるので、関連はオントロジー画面（型とそのひとつ隣）に任せる。
  // 来歴 = ものの作られ方、オントロジー = 型どうしの関連、と持ち場を分ける。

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
