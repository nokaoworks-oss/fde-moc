import { createHash } from "crypto";
import { getConnection } from "@/lib/ontology/store";
import { distinctOptions, getDatasetMeta } from "@/lib/datasets/store";
import { generateId } from "@/lib/utils";
import type { BroadcastDef } from "@/lib/line/schema";
import { multicast, MULTICAST_MAX, type SendResult } from "@/lib/line/client";
import type { LineMessage } from "@/lib/line/render";

/**
 * 一斉送信（server 専用）。
 *
 * 送信は **取り消せない**。だから次の 3 つを守る。
 *  - 送る前に宛先の件数を返して、人に確かめさせる（`audienceOf`）
 *  - 同じ組に同じ鍵（retry key）を付ける。途中で落ちて再実行しても二重に届かない
 *  - 誰に届かなかったかを残す。「全員に送った」とだけ記録すると、
 *    ブロックした人・無効になった ID が黙って消える
 */

/** 宛先を 500 件ずつに分ける（LINE の multicast の上限）。 */
export function chunk(ids: string[], size = MULTICAST_MAX): string[][] {
  if (size < 1) throw new RangeError("分割の大きさは 1 以上にしてください");
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/**
 * 組ごとの再送鍵。
 *
 * 実行の id と組の番号だけで決める ―― 宛先の中身から作ると、
 * 並びが変わっただけで別の鍵になり、同じ人に 2 回届く。
 *
 * LINE が受け付けるのは **16進表記の UUID** なので、ハッシュして 16 進に落とす。
 * 実行 id をそのまま整形すると a〜z が混ざり、UUID として読めない値になる
 * （テストでは気づけない。LINE に送って初めて 400 で落ちる）。
 * 有効期間は最初の要求から 24 時間。
 */
export function retryKeyFor(runId: string, index: number): string {
  const h = createHash("sha256").update(`${runId}:${index}`).digest("hex").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export type Audience = { ids: string[]; dataset: string; problem?: string };

/**
 * 宛先を引く。
 *
 * 重複は SQL 側で畳む（同じ人が 2 回回答していても 1 通）。
 * 条件の意味は画面の絞り込み・検証ルールと同じ（`lib/ontology/filter.ts`）。
 */
export async function audienceOf(def: BroadcastDef): Promise<Audience> {
  const meta = await getDatasetMeta(def.dataset);
  if (!meta) return { ids: [], dataset: def.dataset, problem: "宛先のデータセットがありません" };
  try {
    const rows = await distinctOptions(def.dataset, def.userColumn, def.userColumn, def.where);
    // LINE の利用者 ID は U + 32 桁の 16 進。形の違うものは送らずに外す ――
    // 送ると失敗が返るだけだが、宛先に混ざったままだと件数が信用できなくなる
    const ids = rows.map((r) => r.value).filter((v) => /^U[0-9a-f]{32}$/.test(v));
    return { ids, dataset: def.dataset };
  } catch (e) {
    return {
      ids: [],
      dataset: def.dataset,
      problem: e instanceof Error ? e.message : "宛先を引けませんでした",
    };
  }
}

/**
 * 送信 1 回分の記録。
 *
 * `sent` は **LINE が受け付けた人数**であって、届いた人数ではない。
 * ブロック中・友だちでない人を宛先にしても 200 が返る仕様なので、
 * ここから到達率は分からない（分かるふりをしない）。
 */
export type BroadcastRun = {
  id: string;
  broadcast: string;
  text: string;
  total: number;
  sent: number;
  failed: number;
  startedAt: string;
  finishedAt: string;
  /** 届かなかった組の理由（宛先の中身は残さない）。 */
  detail: string;
};

async function ensure() {
  const c = await getConnection();
  await c.run(
    `create table if not exists line_broadcasts (
       id varchar primary key, broadcast varchar, body varchar,
       total integer, sent integer, failed integer,
       started_at varchar, finished_at varchar, detail varchar
     )`,
  );
  return c;
}

type Sender = (
  to: string[],
  messages: LineMessage[],
  retryKey?: string,
) => Promise<SendResult>;

/**
 * 送る。
 *
 * `sender` を差し替えられるのはテストのため（本物の LINE に送らずに
 * 分割・鍵・記録を確かめる）。呼び出し側は既定のまま使う。
 */
export async function runBroadcast(
  def: BroadcastDef,
  text: string,
  opts: { sender?: Sender } = {},
): Promise<BroadcastRun> {
  const send = opts.sender ?? multicast;
  const runId = generateId("bc_", 10);
  const startedAt = new Date().toISOString();
  const { ids, problem } = await audienceOf(def);
  const messages: LineMessage[] = [{ type: "text", text }];

  let sent = 0;
  const failures: string[] = [];
  if (problem) failures.push(problem);

  const groups = chunk(ids);
  for (let i = 0; i < groups.length; i += 1) {
    const r = await send(groups[i], messages, retryKeyFor(runId, i));
    if (r.ok) {
      sent += groups[i].length;
      if (r.alreadyAccepted) failures.push(`${groups[i].length} 件: 受理済み（再送鍵が一致）`);
      continue;
    }
    failures.push(`${groups[i].length} 件: ${r.status} ${r.detail}`.slice(0, 300));
    // 今月の通数を使い切っている。残りの組を送っても同じ結果なので、ここで止める。
    // 送り続けるのは開発ガイドラインが禁じている「大量リクエスト」にも当たる
    if (r.overQuota) {
      const rest = groups.slice(i + 1).reduce((n, g) => n + g.length, 0);
      if (rest > 0) failures.push(`${rest} 件: 今月の送信可能数を超えたため送っていません`);
      break;
    }
  }

  const run: BroadcastRun = {
    id: runId,
    broadcast: def.id,
    text,
    total: ids.length,
    sent,
    failed: ids.length - sent,
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: failures.join(" / ").slice(0, 2000),
  };

  const c = await ensure();
  const p = await c.prepare(
    `insert into line_broadcasts
       (id, broadcast, body, total, sent, failed, started_at, finished_at, detail)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
  );
  p.bindVarchar(1, run.id);
  p.bindVarchar(2, run.broadcast);
  p.bindVarchar(3, run.text);
  p.bindInteger(4, run.total);
  p.bindInteger(5, run.sent);
  p.bindInteger(6, run.failed);
  p.bindVarchar(7, run.startedAt);
  p.bindVarchar(8, run.finishedAt);
  p.bindVarchar(9, run.detail);
  await p.run();
  return run;
}

/** 送った記録（新しい順）。 */
export async function listRuns(limit = 50): Promise<BroadcastRun[]> {
  const c = await ensure();
  const r = await c.run(
    `select id, broadcast, body, total, sent, failed, started_at, finished_at, detail
     from line_broadcasts order by started_at desc limit ${Number(limit)}`,
  );
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows.map((x) => ({
    id: String(x.id ?? ""),
    broadcast: String(x.broadcast ?? ""),
    text: String(x.body ?? ""),
    total: Number(x.total ?? 0),
    sent: Number(x.sent ?? 0),
    failed: Number(x.failed ?? 0),
    startedAt: String(x.started_at ?? ""),
    finishedAt: String(x.finished_at ?? ""),
    detail: String(x.detail ?? ""),
  }));
}
