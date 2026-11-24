import { readDefs, saveDef, dropDef } from "@/lib/defs/loader";
import { surveyDef, broadcastDef, type SurveyDef, type BroadcastDef } from "@/lib/line/schema";
import { problems } from "@/lib/line/survey";

/**
 * LINE 窓口の宣言の読み書き（server 専用）。
 *
 * 置き場は `defs/line/` 配下にまとめる。基盤の `defs/objects` などと混ぜないのは、
 * この機能を将来別のサービスとして切り出すときに、**フォルダを 1 つ動かすだけ**で
 * 済むようにしておくため（切り出す予定が無くても、混ぜない理由はそれで足りる）。
 *
 * 保存の仕組み（ブランチごとの worktree・Git へのコミット）は基盤から借りる。
 * 宣言が Git の唯一の真実であることは基盤の約束なので、ここで別の保存方法は作らない。
 */

const SURVEYS = "line/surveys";
const BROADCASTS = "line/broadcasts";

export type LineDefs = { surveys: SurveyDef[]; broadcasts: BroadcastDef[] };

export async function loadLineDefs(): Promise<LineDefs> {
  const [surveys, broadcasts] = await Promise.all([readDefs(SURVEYS), readDefs(BROADCASTS)]);
  return {
    surveys: surveys.map((s) => surveyDef.parse(s)),
    broadcasts: broadcasts.map((b) => broadcastDef.parse(b)),
  };
}

/**
 * アンケートを保存する。
 *
 * 宛先の切れた分岐・循環を保存させない。保存できてしまうと、
 * その枝に入った人だけが行き止まりになり、提出も出来ないまま気付かれない。
 */
export async function setSurvey(input: unknown): Promise<SurveyDef> {
  const validated = surveyDef.parse(input);
  const bad = problems(validated);
  if (bad.length) throw new Error(bad.join(" / "));
  await saveDef(
    SURVEYS,
    `${validated.id}.json`,
    validated,
    `アンケートを保存: ${validated.label}`,
  );
  return validated;
}

export async function deleteSurvey(id: string): Promise<void> {
  await dropDef(SURVEYS, `${id}.json`, `アンケートを削除: ${id}`);
}

/** 一斉送信の宛先を保存する。 */
export async function setBroadcast(input: unknown): Promise<BroadcastDef> {
  const validated = broadcastDef.parse(input);
  await saveDef(
    BROADCASTS,
    `${validated.id}.json`,
    validated,
    `一斉送信の宛先を保存: ${validated.label}`,
  );
  return validated;
}

export async function deleteBroadcast(id: string): Promise<void> {
  await dropDef(BROADCASTS, `${id}.json`, `一斉送信の宛先を削除: ${id}`);
}
