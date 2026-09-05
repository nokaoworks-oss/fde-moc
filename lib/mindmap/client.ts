import { z } from "zod";
import { currentAccessToken, currentAuthCookieHeader } from "@/lib/auth/session";
import { mindMap, type MindMap } from "./schema";

/**
 * 要件マップ側（DepsMind）との通信（server 専用）。
 *
 * 取り込みは **API から実マップを読む**のを本筋にする。書き出した Markdown を
 * 読ませる経路のほうが手軽だが、あちらのノード id は書き出し・読み込みで作り直される。
 * id が変われば「同じノードから来た型」を突き合わせられず、読み直すたびに
 * 同じ型が二重に生える。API 越しなら id は保存されたそのものなので鍵にできる。
 *
 * 呼ぶのは本人の資格情報で。特権キーはこちらに置かない
 * ―― 置けば、この基盤が破られたときに全利用者のマップが読める。
 *
 * 渡し方は **cookie**。向こうの API は cookie を読む作りで、Authorization ヘッダを
 * 見ない（lib/api/auth.ts の requireUser → createServerClient）。ヘッダだけ送ると
 * 全部 401 になる。ヘッダも併せて送るのは、向こうが将来対応したときのため。
 */

const site = () => process.env.DEPSMIND_SITE_URL?.replace(/\/+$/, "") ?? "";

export function isMindmapConfigured(): boolean {
  return site() !== "";
}

export class MindmapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MindmapError";
  }
}

async function call(path: string, init?: RequestInit): Promise<unknown> {
  if (!isMindmapConfigured())
    throw new MindmapError("要件マップの接続先が設定されていません（DEPSMIND_SITE_URL）");
  const [token, cookie] = await Promise.all([currentAccessToken(), currentAuthCookieHeader()]);
  if (!token && !cookie)
    throw new MindmapError("要件マップに接続できるログイン情報がありません");
  const res = await fetch(`${site()}${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      ...(cookie ? { cookie } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "content-type": "application/json",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new MindmapError(`要件マップの取得に失敗しました（${res.status}）${detail.slice(0, 200)}`);
  }
  return res.json();
}

const mapSummary = z.object({
  id: z.string(),
  title: z.string().default(""),
  updated_at: z.string().optional(),
});
export type MapSummary = z.infer<typeof mapSummary>;

/** 自分のマップ一覧（本文は含まない）。 */
export async function listMaps(): Promise<MapSummary[]> {
  const body = z.object({ maps: z.array(mapSummary).default([]) }).parse(await call("/api/maps"));
  return body.maps;
}

/** マップ 1 件を本文ごと取る。 */
export async function fetchMap(id: string): Promise<MindMap> {
  const body = z.object({ map: mindMap }).parse(await call(`/api/maps/${encodeURIComponent(id)}`));
  return body.map;
}

/**
 * 仕様マップを新しいマップとして作る。
 *
 * **既存のマップには書き戻さない**。ヒアリングのマップは「顧客が言ったこと」の記録で、
 * 仕様は「こちらが決めたこと」。同じ紙に混ぜると、後から
 * 「これは要望だったのか、こちらの判断だったのか」が誰にも言えなくなる。
 * 別マップなら並べて差分を説明できる。
 */
export async function createMap(title: string, doc: unknown): Promise<{ id: string }> {
  return z
    .object({ id: z.string() })
    .parse(
      await call("/api/maps", { method: "POST", body: JSON.stringify({ title, doc }) }),
    );
}

/** 作ったマップを開く URL（画面がそのまま案内できるように）。 */
export const editorUrl = (id: string) => `${site()}/editor?id=${encodeURIComponent(id)}`;
