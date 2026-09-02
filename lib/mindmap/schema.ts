import { z } from "zod";

/**
 * 要件マップ（外部のマインドマップ）の受け入れスキーマ。
 *
 * 向こうの保存形式そのものではなく、**こちらが読む分だけ**を宣言する。
 * 全部を写すと、向こうが色や吹き出しを増やすたびにこちらが壊れる。
 * 読まない項目（見た目・座標・テーマ）は Zod が黙って落とす。
 *
 * 逆に、ここに無い形のものは受け取らない。境界では必ず parse する。
 */

export type MindNode = {
  id: string;
  text: string;
  note?: string;
  /** 未指定＝チェックボックス無し。false＝未チェック（＝まだ確認できていない）。 */
  checkbox?: boolean;
  url?: string;
  children: MindNode[];
};

export const mindNode: z.ZodType<MindNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    text: z.string().default(""),
    note: z.string().optional(),
    checkbox: z.boolean().optional(),
    url: z.string().optional(),
    children: z.array(mindNode).default([]),
  }),
);

/** 木の外に引かれた関連線。ここだけが「もの同士のつながり」を持つ。 */
export const mindRelation = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
});
export type MindRelation = z.infer<typeof mindRelation>;

export const mindDoc = z.object({
  root: mindNode,
  /** ルートに繋がっていない独立した木（フローティングトピック）。 */
  floating: z.array(mindNode).default([]),
  relations: z.array(mindRelation).default([]),
});
export type MindDoc = z.infer<typeof mindDoc>;

/** マップ 1 件（取込の入力）。 */
export const mindMap = z.object({
  id: z.string().min(1),
  title: z.string().default(""),
  doc: mindDoc,
});
export type MindMap = z.infer<typeof mindMap>;

/** この基盤が出所として記録するシステム名。 */
export const MINDMAP_SYSTEM = "depsmind";
