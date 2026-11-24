import { listDatasets } from "@/lib/datasets/store";
import { problems } from "@/lib/line/survey";
import type { LineDefs } from "@/lib/line/defs";
import type { CIIssue } from "@/lib/ci/types";

/**
 * LINE の窓口（アンケート・予約・一斉送信）の整合性。
 *
 * ここを見ないと、住民が答え終わった瞬間に初めて壊れが分かる ――
 * 書き込み先の列が無い、空き枠のマスタが消えている、宛先の列名が変わった。
 * どれも住民の側では「送れない」としか見えないので、デプロイの前に出す。
 */
export async function checkLine(defs: LineDefs): Promise<CIIssue[]> {
  const issues: CIIssue[] = [];
  const datasets = await listDatasets();
  const byId = new Map(datasets.map((d) => [d.id, d]));
  const colsOf = (id: string) => new Set((byId.get(id)?.columns ?? []).map((c) => c.name));

  for (const sv of defs.surveys) {
    const file = `defs/line/surveys/${sv.id}.json`;
    for (const m of problems(sv))
      issues.push({
        message: `${sv.id}: ${m}`,
        cause: "アンケートの定義そのものに矛盾があります",
        fix: `${file} を直してください`,
      });
    const ds = byId.get(sv.dataset);
    if (!ds) {
      issues.push({
        message: `${sv.id}: 回答の書き込み先 ${sv.dataset} が存在しない`,
        cause: "書き込み先のデータセットが削除された、またはまだ取り込まれていません",
        fix: `「データ取り込み」で入れ物を作るか、不要なら ${file} を削除してください`,
      });
      continue;
    }
    if (ds.pipelineId !== undefined)
      issues.push({
        message: `${sv.id}: 「${ds.name}」は計算で作られたデータセットなので回答を書けない`,
        cause: "派生データセットは再計算で作り直されるため、回答を書くと消えます",
        fix: `取込元のデータセットを書き込み先にしてください（${file}）`,
      });
    const cols = colsOf(sv.dataset);
    const need = [
      sv.idColumn,
      sv.userColumn,
      ...(sv.answeredAtColumn ? [sv.answeredAtColumn] : []),
      ...sv.questions.map((q) => q.column),
      ...sv.questions.flatMap((q) => (q.addressColumn ? [q.addressColumn] : [])),
      ...sv.unique,
    ];
    for (const n of [...new Set(need)])
      if (!cols.has(n))
        issues.push({
          message: `${sv.id}: 「${ds.name}」に列 ${n} が無い`,
          cause: "回答を書く先の列がありません。このままでは受付そのものができません",
          fix: `「データセット」画面で「${ds.name}」に列 ${n} を足してください`,
        });
    for (const q of sv.questions) {
      if (!q.optionsFrom) continue;
      const src = byId.get(q.optionsFrom.dataset);
      if (!src) {
        issues.push({
          message: `${sv.id}.${q.id}: 選択肢の元 ${q.optionsFrom.dataset} が存在しない`,
          cause: "選択肢を引くマスタが削除されています（住民は何も選べません）",
          fix: `マスタを取り込み直すか、${file} の選択肢の指定を直してください`,
        });
        continue;
      }
      const sc = colsOf(q.optionsFrom.dataset);
      for (const n of [
        q.optionsFrom.valueColumn,
        q.optionsFrom.labelColumn,
        ...q.optionsFrom.where.flatMap((w) => [
          w.attribute,
          ...(w.valueAttribute ? [w.valueAttribute] : []),
        ]),
      ])
        if (!sc.has(n))
          issues.push({
            message: `${sv.id}.${q.id}: 「${src.name}」に列 ${n} が無い`,
            cause: "選択肢の指定が今のマスタと合っていません",
            fix: `${file} の選択肢の指定を直してください`,
          });
    }
  }

  for (const b of defs.broadcasts) {
    const file = `defs/line/broadcasts/${b.id}.json`;
    const ds = byId.get(b.dataset);
    if (!ds) {
      issues.push({
        message: `${b.id}: 宛先の元 ${b.dataset} が存在しない`,
        cause: "宛先を引くデータセットがありません（誰にも送れません）",
        fix: `データセットを取り込み直すか、不要なら ${file} を削除してください`,
      });
      continue;
    }
    const cols = colsOf(b.dataset);
    for (const n of [
      b.userColumn,
      ...b.where.flatMap((w) => [w.attribute, ...(w.valueAttribute ? [w.valueAttribute] : [])]),
    ])
      if (!cols.has(n))
        issues.push({
          message: `${b.id}: 「${ds.name}」に列 ${n} が無い`,
          cause: "宛先の絞り込みが今のデータと合っていません。送り先を間違えると取り消せません",
          fix: `${file} の宛先の指定を直してください`,
        });
  }

  return issues;
}
