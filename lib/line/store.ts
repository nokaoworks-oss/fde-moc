import { getConnection } from "@/lib/ontology/store";
import type { Answers } from "@/lib/line/survey";

/**
 * 進行中の会話と、処理済みイベントの記録（DuckDB, server 専用）。
 *
 * ここに置くのは **業務データではない**（回答が確定するまでの途中の状態）。
 * だから汎用 objects/links にも、取込元データセットにも入れない。
 * 確定したらデータセットに 1 行書いて、ここからは消える。
 *
 * 会話の状態として持つのは「どのアンケートか」と「回答」だけ。
 * 何問目かは持たない ―― 経路は定義から引き直す（`lib/line/survey.ts` の理由と同じ）。
 */

export type Thread = {
  userId: string;
  survey: string;
  answers: Answers;
  /** 選択肢の頁（13 個を超える質問のため）。 */
  page: number;
  /** asking: まだ聞いている / review: 確認画面を出した。 */
  stage: "asking" | "review";
  /**
   * 複数選択で、いま選ばれている途中の値。
   *
   * 回答（`answers`）には「選び終わった」を押すまで入れない ――
   * 入れてしまうと経路が先へ進み、1 つ選んだ時点で次の質問になる。
   * 持つのは **いま聞いている質問 1 つ分だけ**。前の質問に戻れば捨てる
   * （段階を覚えているのではなく、入力途中の値を預かっているだけ）。
   */
  picking: { question: string; values: string[] } | null;
  updatedAt: string;
};

async function ensure() {
  const c = await getConnection();
  await c.run(
    `create table if not exists line_threads (
       user_id varchar primary key, survey varchar, answers varchar,
       page integer, stage varchar, updated_at varchar, picking varchar
     )`,
  );
  // 後から足した列は「無ければ足す」。例外に頼ると、取引の中で呼ばれたときに
  // その失敗が巻き添えになる（datasets 側と同じ理由）
  const cols = await c.run(`select name from pragma_table_info('line_threads')`);
  const have = new Set(
    ((await cols.getRowObjects()) as { name: unknown }[]).map((r) => String(r.name)),
  );
  if (!have.has("picking")) await c.run(`alter table line_threads add column picking varchar`);
  // 処理済みイベント。LINE は「同じイベントが 2 回届くことがある」と明記しており、
  // 再送も来る。本文や時刻では重複を判定できないので webhookEventId を鍵にする
  await c.run(
    `create table if not exists line_seen (event_id varchar primary key, seen_at varchar)`,
  );
  return c;
}

export async function getThread(userId: string): Promise<Thread | null> {
  const c = await ensure();
  const p = await c.prepare(
    `select survey, answers, page, stage, updated_at, picking from line_threads where user_id = $1`,
  );
  p.bindVarchar(1, userId);
  const rows = (await (await p.run()).getRowObjects()) as Record<string, unknown>[];
  const row = rows[0];
  if (!row) return null;
  let answers: Answers = {};
  try {
    const parsed = JSON.parse(String(row.answers ?? "{}")) as unknown;
    // 中身が壊れていても会話を落とさない（最初から聞き直しになるだけ）
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      answers = Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v ?? "")]),
      );
  } catch {
    answers = {};
  }
  return {
    userId,
    survey: String(row.survey ?? ""),
    answers,
    page: Number(row.page ?? 0),
    stage: row.stage === "review" ? "review" : "asking",
    picking: readPicking(row.picking),
    updatedAt: String(row.updated_at ?? ""),
  };
}

/** 選びかけを読む。壊れていても会話を落とさない（選び直しになるだけ）。 */
function readPicking(raw: unknown): Thread["picking"] {
  try {
    const v = JSON.parse(String(raw ?? "null")) as unknown;
    if (!v || typeof v !== "object") return null;
    const o = v as { question?: unknown; values?: unknown };
    if (typeof o.question !== "string" || !Array.isArray(o.values)) return null;
    return { question: o.question, values: o.values.map((x) => String(x ?? "")) };
  } catch {
    return null;
  }
}

export async function setThread(t: Omit<Thread, "updatedAt">): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(
    `insert into line_threads (user_id, survey, answers, page, stage, updated_at, picking)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (user_id) do update set
       survey = excluded.survey, answers = excluded.answers,
       page = excluded.page, stage = excluded.stage,
       updated_at = excluded.updated_at, picking = excluded.picking`,
  );
  p.bindVarchar(1, t.userId);
  p.bindVarchar(2, t.survey);
  p.bindVarchar(3, JSON.stringify(t.answers));
  p.bindInteger(4, t.page);
  p.bindVarchar(5, t.stage);
  p.bindVarchar(6, new Date().toISOString());
  p.bindVarchar(7, JSON.stringify(t.picking));
  await p.run();
}

export async function clearThread(userId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(`delete from line_threads where user_id = $1`);
  p.bindVarchar(1, userId);
  await p.run();
}

/**
 * このイベントを初めて見たかを記録する。2 回目は false。
 *
 * 判定と記録を 1 文でやる（`on conflict do nothing ... returning`）。
 * 「見たか調べる」→「記録する」に分けると、同じイベントが同時に 2 回届いたとき
 * 両方が「初めて」と答えて、申請が 2 件できる。
 */
export async function markSeen(eventId: string): Promise<boolean> {
  if (!eventId) return true; // id が無いイベントは重複判定できない。処理はする
  const c = await ensure();
  const p = await c.prepare(
    `insert into line_seen (event_id, seen_at) values ($1, $2)
     on conflict (event_id) do nothing returning event_id`,
  );
  p.bindVarchar(1, eventId);
  p.bindVarchar(2, new Date().toISOString());
  const rows = await (await p.run()).getRowObjects();
  return rows.length > 0;
}

/**
 * 古い記録を落とす。
 *
 * LINE の再送は長くは続かないので、ここを無限に伸ばす意味がない。
 * 放置すると、窓口を長く使うほど重複判定のテーブルだけが育ち続ける。
 */
export async function sweepSeen(days = 7): Promise<number> {
  const c = await ensure();
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  const p = await c.prepare(`delete from line_seen where seen_at < $1 returning event_id`);
  p.bindVarchar(1, cutoff);
  return (await (await p.run()).getRowObjects()).length;
}

/**
 * 放置された会話を落とす。
 *
 * 途中でやめた人の回答が残り続けると、半端な個人情報を抱えることになる。
 * 「残したほうが親切」ではなく「預かったままにしない」を既定にする。
 */
export async function sweepThreads(days = 3): Promise<number> {
  const c = await ensure();
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  const p = await c.prepare(`delete from line_threads where updated_at < $1 returning user_id`);
  p.bindVarchar(1, cutoff);
  return (await (await p.run()).getRowObjects()).length;
}
