import type { ObjectDef } from "@/lib/ontology/schema";
import type { MindDoc, MindNode, MindRelation } from "./schema";

/**
 * 今の定義 → 要件マップ（純関数）。
 *
 * 出来上がったオントロジーを、顧客に見せられる 1 枚の図にして戻す。
 * 「言ったこと」がどう「決めたこと」になったかを並べて説明できるようにするのが目的。
 *
 * **定義しか受け取らない**（引数は ObjectDef[] だけ）。実データを渡せないので、
 * 顧客の業務データが外部サービスへ出ていくことが型の上で起こらない。
 * 出るのは型名・属性名・関係だけ。
 */

/**
 * 生成したノードの id。定義から決まる（＝作り直しても同じ）。
 *
 * ここが安定していることには意味がある。この図を読み直したとき、
 * ノード id で既存の型と突き合わせられるので、同じ型がもう一度生えない。
 */
export const specNodeId = {
  object: (type: string) => `o:${type}`,
  attribute: (type: string, name: string) => `a:${type}.${name}`,
  link: (type: string, name: string) => `l:${type}.${name}`,
};

/**
 * こちらが書き出した図のノードか。
 *
 * 取込側が「この注記は人が書いた説明ではなく、機械が付けた注記だ」と判断するのに使う。
 * ヒアリングで人が描くノード id は乱数由来（`:` を含まない）なので取り違えない。
 */
export const isSpecNodeId = (id: string) => /^[oal]:/.test(id);

const TYPE_LABEL: Record<string, string> = {
  string: "文字",
  number: "数値",
  date: "日付",
  boolean: "はい/いいえ",
  enum: "選択肢",
};

/**
 * 図にする。階層は取込の既定と同じ（第1階層＝型、第2階層＝属性）にしてある。
 * ずらすと、この図を読み直したときに型と属性が入れ替わる。
 */
export function buildSpecMap(objects: ObjectDef[], title: string): MindDoc {
  const known = new Set(objects.map((o) => o.type));
  const relations: MindRelation[] = [];

  const children: MindNode[] = objects.map((o) => {
    for (const l of o.links) {
      // 参照先が無い関係は線を引かない（引くと壊れた図になる）
      if (!known.has(l.to)) continue;
      relations.push({
        id: specNodeId.link(o.type, l.name),
        from: specNodeId.object(o.type),
        to: specNodeId.object(l.to),
        label: l.label,
      });
    }
    return {
      id: specNodeId.object(o.type),
      text: o.label,
      note: o.type,
      children: o.attributes.map((a) => ({
        id: specNodeId.attribute(o.type, a.name),
        text: a.label,
        // 機械キーと型は本文ではなくメモに置く。本文に混ぜると、
        // この図を読み直したときに属性名そのものが変わってしまう
        note: [a.name, TYPE_LABEL[a.type] ?? a.type, a.required ? "必須" : ""]
          .filter(Boolean)
          .join(" / "),
        children: [],
      })),
    };
  });

  return {
    root: { id: "spec:root", text: title, children },
    floating: [],
    relations,
  };
}
