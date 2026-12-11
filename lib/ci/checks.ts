import type { OntologyRegistry } from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { loadVisionSamples } from "@/lib/ai/scenarios";
import { search } from "@/lib/ontology/store";
import { listDatasets } from "@/lib/datasets/store";
import { referencedIds } from "@/lib/datasets/transform";
import { referencedDatasetsOfGraph } from "@/lib/datasets/pipeline-graph";
import { materializeStatuses } from "@/lib/datasets/materialize";
import { runChecks as runDataChecks } from "@/lib/checks/engine";
import { validateCheck } from "@/lib/checks/validate";
import { isAccessError } from "@/lib/auth/session";
import { listScopes } from "@/lib/accounts/access-store";
import { dashboardLeaks, danglingScopeRefs, unassignedObjects } from "@/lib/accounts/scope";
import { danglingPublications } from "@/lib/publish/view";
import { listPublic } from "@/lib/publish/store";
import type { CIIssue, CheckResult } from "@/lib/ci/types";
// ここは **検証の合成点**。用途特化の機能の検証を足すならこの 1 箇所に足す
// （基盤 → 用途特化 の向きの依存を許すのはここだけ）。
// 合成を呼び出し側（/ci の route）に出すと、別の入口（デプロイ前の確認など）から
// 呼んだときに機能の検証だけ黙って抜けるので、ここに置く。
//
// LINE 窓口は別のサービス（../line-gateway）に切り出したので、ここからは消えた。
// 向こうは自分の defs と自分の検証を持ち、基盤からは API（app/api/service/）
// 越しに借りるだけ ―― **こちらから向こうを参照しない**。

/**
 * CI/CD の検証エンジン。defs（設定）を足したら「壊れていないか＝デプロイ可能か」を機械的に確認する。
 * - 参照整合性（リンク先・属性・アクション等の参照が全て実在）
 * - Vision台本の整合性（対象オブジェクト・抽出属性が実在）
 * - 検索性能（クエリ実行時間が閾値内）
 * 静的検査(validateRegistry)は store 不要 → CI(テスト)でも実行できる。
 */

export type { CIIssue, CheckResult } from "@/lib/ci/types";

/** 参照整合性の検証（純粋・store不要）。問題点の配列を返す（空なら健全）。 */
export function validateRegistry(reg: OntologyRegistry): string[] {
  const issues: string[] = [];
  const types = new Set(reg.objects.map((o) => o.type));
  const byType = new Map(reg.objects.map((o) => [o.type, o]));
  const attrSet = (t: string) =>
    new Set(byType.get(t)?.attributes.map((a) => a.name) ?? []);

  // リンク先の型が実在
  for (const o of reg.objects)
    for (const l of o.links)
      if (!types.has(l.to)) issues.push(`${o.type}.${l.name} → 未知の型 ${l.to}`);

  // ルール: target / via チェーン / 源泉属性 / 設定属性
  for (const r of reg.rules) {
    if (!types.has(r.target)) {
      issues.push(`rule ${r.id}: 未知の target ${r.target}`);
      continue;
    }
    let cur = r.target;
    for (const ln of r.via) {
      const link = byType.get(cur)?.links.find((l) => l.name === ln);
      if (!link) {
        issues.push(`rule ${r.id}: リンク ${ln} が ${cur} に無い`);
        break;
      }
      cur = link.to;
    }
    // 源泉属性は「先頭の非空を採用」で欠落を許容する設計のため必須対象にしない
    const tas = attrSet(r.target);
    const setAttrs = new Set([
      ...Object.values(r.map).flatMap((m) => Object.keys(m)),
      ...Object.keys(r.default),
    ]);
    for (const a of setAttrs)
      if (!tas.has(a)) issues.push(`rule ${r.id}: 設定属性 ${a} が ${r.target} に無い`);
  }

  // アクション: object / 条件・効果属性
  for (const a of reg.actions) {
    if (!types.has(a.object)) {
      issues.push(`action ${a.id}: 未知の object ${a.object}`);
      continue;
    }
    const as = attrSet(a.object);
    for (const w of a.when)
      if (!as.has(w.attribute))
        issues.push(`action ${a.id}: 条件属性 ${w.attribute} 無し`);
    for (const s of a.set)
      if (!as.has(s.attribute))
        issues.push(`action ${a.id}: 効果属性 ${s.attribute} 無し`);
  }

  // フロー: steps が実在アクションを参照し、対象が一致
  const actionById = new Map(reg.actions.map((a) => [a.id, a]));
  for (const f of reg.flows) {
    if (!types.has(f.object)) issues.push(`flow ${f.id}: 未知の object ${f.object}`);
    for (const st of f.steps) {
      const act = actionById.get(st.action);
      if (!act) issues.push(`flow ${f.id}: 未知のアクション ${st.action}`);
      else if (act.object !== f.object)
        issues.push(`flow ${f.id}: アクション ${st.action} の対象が不一致`);
    }
  }

  // トリガー: 監視対象 object / フィルタ属性 / 効果が実在アクション・フローを参照
  const flowById = new Map(reg.flows.map((f) => [f.id, f]));
  for (const t of reg.triggers) {
    if (!types.has(t.on.object)) {
      issues.push(`trigger ${t.id}: 未知の object ${t.on.object}`);
      continue;
    }
    const as = attrSet(t.on.object);
    for (const w of t.when)
      if (!as.has(w.attribute))
        issues.push(`trigger ${t.id}: フィルタ属性 ${w.attribute} 無し`);
    if (t.effect.kind === "action") {
      const act = actionById.get(t.effect.action);
      if (!act) issues.push(`trigger ${t.id}: 未知のアクション ${t.effect.action}`);
      else if (act.object !== t.on.object)
        issues.push(`trigger ${t.id}: アクション ${t.effect.action} の対象が不一致`);
    } else {
      const flw = flowById.get(t.effect.flow);
      if (!flw) issues.push(`trigger ${t.id}: 未知のフロー ${t.effect.flow}`);
      else if (flw.object !== t.on.object)
        issues.push(`trigger ${t.id}: フロー ${t.effect.flow} の対象が不一致`);
    }
  }

  // 検証ルール: object / 条件属性・比較先の属性
  // 間違っていても判定は 0 件＝緑に見えるので、ここで必ず挙げる。
  for (const c of reg.checks) issues.push(...validateCheck(c, reg.objects));

  // ダッシュボード: object / groupBy 属性
  for (const d of reg.dashboards)
    for (const t of d.tiles) {
      // groupBy は未存在でも実行時は「未設定」で安全に描画されるため必須対象にしない
      if (!types.has(t.object))
        issues.push(`dashboard ${d.id}: 未知の object ${t.object}`);
    }

  // 帳票/通知: object / when 属性 / 各欄の via チェーン・到達属性
  for (const doc of reg.documents) {
    if (!types.has(doc.object)) {
      issues.push(`document ${doc.id}: 未知の object ${doc.object}`);
      continue;
    }
    for (const w of doc.when)
      if (!attrSet(doc.object).has(w.attribute))
        issues.push(`document ${doc.id}: 発行条件の属性 ${w.attribute} 無し`);
    for (const f of doc.fields) {
      let cur = doc.object;
      let okChain = true;
      for (const ln of f.via) {
        const link = byType.get(cur)?.links.find((l) => l.name === ln);
        if (!link) {
          issues.push(`document ${doc.id}: リンク ${ln} が ${cur} に無い`);
          okChain = false;
          break;
        }
        cur = link.to;
      }
      if (okChain && !attrSet(cur).has(f.attribute))
        issues.push(`document ${doc.id}: 属性 ${f.attribute} が ${cur} に無い`);
    }
  }

  return issues;
}

/**
 * パイプラインの整合性（defs/pipelines が実在のデータセット・列・型を参照しているか）。
 * 参照切れ＝再計算が壊れる状態を、実行前に検出する（デプロイゲート）。
 */
export async function checkPipelines(reg: OntologyRegistry): Promise<CIIssue[]> {
  const issues: CIIssue[] = [];
  const datasets = await listDatasets();
  const dsIds = new Set(datasets.map((d) => d.id));
  const dsNames = new Map(datasets.map((d) => [d.id, d.name]));
  const colsOf = new Map(datasets.map((d) => [d.id, new Set(d.columns.map((c) => c.name))]));
  const idx = indexObjects(reg.objects);
  const plFile = (id: string) => `defs/pipelines/${id}.json`;

  for (const p of reg.pipelines) {
    if (p.kind === "transform" || p.kind === "graph") {
      const inputs =
        p.kind === "transform" ? referencedIds(p.spec) : referencedDatasetsOfGraph(p.graph);
      for (const ref of inputs)
        if (!dsIds.has(ref)) issues.push({
          message: `${p.id}: 入力データセット ${ref} が存在しない`,
          cause: "パイプラインが参照している入力データセットが削除された、またはまだ取り込まれていません",
          fix: `「データ取り込み」で元データを再取込するか、不要なら ${plFile(p.id)} を削除してください`,
        });
      if (!dsIds.has(p.output.dataset))
        issues.push({
          message: `${p.id}: 出力先データセット ${p.output.dataset} が存在しない`,
          cause: "パイプラインの出力先データセットが削除されました。パイプラインを一度も実行していないか、出力が手動削除された可能性があります",
          fix: `「パイプライン」画面で再実行して出力を再生成するか、不要なら ${plFile(p.id)} を削除してください`,
        });
      continue;
    }
    // objectify
    if (!dsIds.has(p.source)) {
      issues.push({
        message: `${p.id}: 入力データセット ${p.source} が存在しない`,
        cause: "オブジェクト化パイプラインの入力元データセットが削除された、またはまだ取り込まれていません",
        fix: `「データ取り込み」で元データを再取込するか、不要なら ${plFile(p.id)} を削除してください`,
      });
      continue;
    }
    const srcName = dsNames.get(p.source) ?? p.source;
    const cols = colsOf.get(p.source) ?? new Set<string>();
    if (!cols.has(p.idColumn)) issues.push({
      message: `${p.id}: ID列「${p.idColumn}」がデータセット「${srcName}」に無い`,
      cause: `入力データセット「${srcName}」のスキーマが変わり、IDとして指定されていた列が存在しなくなりました`,
      fix: `「パイプライン」画面でID列の指定を現在の列名に修正してください`,
    });
    for (const m of p.map)
      if (!cols.has(m.column)) issues.push({
        message: `${p.id}: マッピング列「${m.column}」がデータセット「${srcName}」に無い`,
        cause: `入力データセット「${srcName}」のスキーマが変わり、マッピングで指定されていた列が存在しなくなりました`,
        fix: `「パイプライン」画面で属性マッピングの列名を現在の列名に修正してください`,
      });
    const t = idx[p.target];
    if (!t) {
      issues.push({
        message: `${p.id}: オブジェクト型「${p.target}」が存在しない`,
        cause: "オブジェクト化の出力先として指定されたオブジェクト型がオントロジーから削除されました",
        fix: `「オントロジー」画面でオブジェクト型を再作成するか、不要なら ${plFile(p.id)} を削除してください`,
      });
      continue;
    }
    const links = new Set(t.links.map((l) => l.name));
    for (const lm of p.linkMap) {
      if (!links.has(lm.link)) issues.push({
        message: `${p.id}: リンク「${lm.link}」がオブジェクト型「${p.target}」に無い`,
        cause: `オブジェクト型「${p.target}」からリンク定義「${lm.link}」が削除されました`,
        fix: `「オントロジー」画面でリンクを再追加するか、「パイプライン」画面でリンクマッピングを削除してください`,
      });
      if (!cols.has(lm.column)) issues.push({
        message: `${p.id}: リンク列「${lm.column}」がデータセット「${srcName}」に無い`,
        cause: `入力データセット「${srcName}」のスキーマが変わり、リンクマッピングの列が存在しなくなりました`,
        fix: `「パイプライン」画面でリンクマッピングの列名を現在の列名に修正してください`,
      });
    }
  }
  return issues;
}

/** Vision 台本の整合性（対象オブジェクト実在・抽出属性が実在）。 */
export async function checkVisionSamples(
  reg: OntologyRegistry,
): Promise<string[]> {
  const issues: string[] = [];
  const idx = indexObjects(reg.objects);
  const file = await loadVisionSamples();
  for (const s of file.samples) {
    const def = idx[s.object];
    if (!def) {
      issues.push(`${s.id}: 未知の object ${s.object}`);
      continue;
    }
    const attrs = new Set(def.attributes.map((a) => a.name));
    for (const k of Object.keys(s.extract))
      if (!attrs.has(k)) issues.push(`${s.id}: 属性 ${k} が ${s.object} に無い`);
  }
  return issues;
}

/** 全チェック（in-app: 検索性能も測る）。 */
export async function runChecks(): Promise<{ results: CheckResult[]; ok: boolean }> {
  const results: CheckResult[] = [];

  let reg: OntologyRegistry;
  try {
    reg = await loadRegistry();
    results.push({
      name: "定義の検証（スキーマ）",
      ok: true,
      detail: `objects ${reg.objects.length} / pipelines ${reg.pipelines.length} / rules ${reg.rules.length} / actions ${reg.actions.length} / flows ${reg.flows.length} / triggers ${reg.triggers.length} / connections ${reg.connections.length} / contours ${reg.contours.length} / documents ${reg.documents.length}`,
    });
  } catch (e) {
    // 認可で止まったものは検証の失敗ではない。ここで NG として報告すると
    // 「定義が壊れている」と読まれ、直す先を探して時間を失う
    if (isAccessError(e)) throw e;
    results.push({
      name: "定義の検証（スキーマ）",
      ok: false,
      detail: e instanceof Error ? e.message : String(e),
    });
    return { results, ok: false };
  }

  const integrity = validateRegistry(reg);
  results.push({
    name: "参照整合性（デプロイ可否）",
    ok: integrity.length === 0,
    detail: integrity.length ? `${integrity.length}件の問題` : "全参照OK",
    issues: integrity.length ? integrity.map((m) => ({ message: m })) : undefined,
  });

  const pIssues = await checkPipelines(reg);
  results.push({
    name: "パイプラインの整合性",
    ok: pIssues.length === 0,
    detail: pIssues.length ? `${pIssues.length}件の問題` : "全パイプラインの参照OK",
    issues: pIssues.length ? pIssues : undefined,
  });

  // 確定（書き戻し）済みの行が、今の計算結果と食い違っていないか。
  // 年次繰越のあとに前期を修正すると、繰越済みの行だけが古いまま残る ――
  // これを黙って見逃すと帳簿が信用できなくなるので、デプロイゲートで検出する。
  const mats = await materializeStatuses(reg);
  const mIssues: CIIssue[] = mats
    .filter((m) => m.stale > 0)
    .map((m) => ({
      message: `${m.targetName}: 確定済みの ${m.stale} 件が「${m.sourceName}」の計算結果と食い違っています`,
      cause:
        "確定（書き戻し）したあとに元データが変わりました。書き戻した行は実データなので自動では追従しません",
      fix: `「データセット」画面で「${m.sourceName}」を開き、「上書きして再確定」で確定し直してください`,
    }));
  results.push({
    name: "確定済みデータの整合性",
    ok: mIssues.length === 0,
    detail: mats.length === 0
      ? "確定の宣言なし"
      : mIssues.length
        ? `${mIssues.length}件の食い違い`
        : `${mats.length}件の確定すべて一致`,
    issues: mIssues.length ? mIssues : undefined,
  });

  // データの妥当性（defs/checks の宣言）。構造は正しくても中身が疑わしいことがある。
  // 自動では直さないので、ここは失敗にせず「確認してほしい件数」として出す。
  // 「見たうえで直さない」と判断済みのものは要確認から外れている（count が未確認数）。
  // 確認済みの件数は detail に出す ―― 黙って減らすと、隠したのか直したのか分からない。
  const allHits = await runDataChecks(reg);
  const dataHits = allHits.filter((h) => h.count > 0);
  const acked = allHits.reduce((a, h) => a + h.acknowledged, 0);
  const errors = dataHits.filter((h) => h.severity === "error");
  results.push({
    name: "データの妥当性",
    ok: errors.length === 0,
    detail: reg.checks.length === 0
      ? "検証ルール未設定"
      : dataHits.length === 0
        ? `${reg.checks.length}件のルールすべて問題なし` + (acked ? `（確認済み ${acked}件）` : "")
        : `${dataHits.reduce((a, h) => a + h.count, 0)}件が要確認` +
          (acked ? `（ほかに確認済み ${acked}件）` : ""),
    issues: dataHits.length
      ? dataHits.map((h) => ({
          message: `${h.label}: ${h.objectLabel} ${h.count}件`,
          cause: h.message,
          fix: h.hint ?? "内容を確認し、必要なら訂正してください（自動では直しません）",
        }))
      : undefined,
  });

  // アクセス権の取りこぼし。配った内容は画面に出るが、**配り忘れは出ない**
  // ―― どの業務にも入っていない型は管理者以外の誰にも見えないので、ここで挙げる。
  // 失敗にはしない（まだ配る途中のこともある）。自動では直さない。
  const scopes = await listScopes();
  const objIdx = indexObjects(reg.objects);
  const accessIssues: CIIssue[] = [];

  // **業務が 1 つも無くても見る。** 一般公開は業務の設定と関係なく成立するので、
  // `if (scopes.length)` の中に入れると、業務を配る前の作業空間では黙る
  // （実際にそう書いてしまい、業務 0 件では一度も出なかった）
  for (const d of danglingPublications(await listPublic(), reg.dashboards.map((x) => x.id)))
    accessIssues.push({
      message: `一般公開しているアプリ「${d}」が、もう存在しない`,
      cause:
        "配ったリンクは生きたままです。同じ id でアプリを作り直すと、誰も公開を承認していない中身がそのリンクから出ます",
      fix: "アクセス管理で公開を止めるか、そのアプリを元に戻してください",
    });

  if (scopes.length) {
    for (const t of unassignedObjects(scopes, reg.objects.map((o) => o.type)))
      accessIssues.push({
        message: `${objIdx[t]?.label ?? t}: どの業務にも入っていない`,
        cause: "業務に入っていない型は、管理者以外の誰にも見えません",
        fix: "アクセス管理でいずれかの業務に入れるか、見せない型なら意図どおりです",
      });
    for (const d of danglingScopeRefs(
      scopes,
      reg.objects.map((o) => o.type),
      reg.dashboards.map((x) => x.id),
      reg.lineageViews.map((x) => x.id),
    ))
      accessIssues.push({
        message: `業務「${scopes.find((s2) => s2.id === d.scope)?.label ?? d.scope}」が、もう無い${
          d.kind === "object" ? "型" : d.kind === "dashboard" ? "業務アプリ" : "データ来歴ファイル"
        }「${d.ref}」を指している`,
        cause: "配っているつもりの数と、実際に配られている数が食い違います",
        fix: "アクセス管理でその参照を外してください",
      });
    for (const l of dashboardLeaks(
      scopes,
      new Map(reg.dashboards.map((x) => [x.id, [...new Set(x.tiles.map((t) => t.object))]])),
    ))
      accessIssues.push({
        message: `業務「${scopes.find((s2) => s2.id === l.scope)?.label ?? l.scope}」の業務アプリが、${l.objects
          .map((o) => objIdx[o]?.label ?? o)
          .join("、")} の行をアプリ越しに出す`,
        cause:
          "業務アプリはアプリ単位で配るので、中のウィジェットが読む型は問いません（件数だけ見せるための作り）",
        fix: "その型もこの業務に入れるか、表ウィジェットを集計ウィジェットに替えてください",
      });
  }
  results.push({
    name: "アクセス権の取りこぼし",
    ok: true,
    // 件数を先に見る。業務が未設定でも一般公開の取りこぼしは出るので、
    // 「業務が未設定」を先に書くと、下に並んでいる指摘と食い違う
    detail:
      accessIssues.length > 0
        ? `${accessIssues.length}件が要確認`
        : scopes.length === 0
          ? "業務が未設定（単体インストールでは使いません）"
          : `${scopes.length}件の業務すべて問題なし`,
    issues: accessIssues.length ? accessIssues : undefined,
  });

  const vIssues = await checkVisionSamples(reg);
  results.push({
    name: "Vision台本の整合性",
    ok: vIssues.length === 0,
    detail: vIssues.length ? `${vIssues.length}件の問題` : "全Vision台本の属性OK",
    issues: vIssues.length ? vIssues.map((m) => ({ message: m })) : undefined,
  });

  const t0 = performance.now();
  const hits = await search("");
  const ms = performance.now() - t0;
  results.push({
    name: "検索性能",
    ok: ms < 500,
    detail: `全件走査を ${ms.toFixed(1)}ms で ${hits.length}件（閾値 500ms）`,
    ms,
  });

  return { results, ok: results.every((r) => r.ok) };
}
