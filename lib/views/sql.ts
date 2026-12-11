import type { ViewDef } from "@/lib/ontology/schema";

/**
 * 識別子の引用。`lib/datasets/sql-ops` にも同じものがあるが、あちらを import すると
 * store → views/sql → sql-ops → store で循環する。1 行なのでここに置く。
 */
const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

/**
 * ビューの SQL を組む（純関数・副作用なし）。
 *
 * ビューは **元データセットの和集合を読み取り時に合成するだけ** で、行を 1 件も複製しない。
 * データセットのように見えて中身を持たないので、パイプラインの **入力にはできるが出力にはできない**
 * ―― 出力にすると「指し示す先」と「書き込む先」が同じになり、何を指しているのか決まらなくなる。
 *
 * 主キーを与えると重複排除する。同じ主キーの行が複数あるときは `resolveBy` の値が
 * **大きい行を残す**（更新日時を入れておくと「最新を残す」になる）。
 *
 * 並び順は「重複排除 → 削除列で除外」の順。逆にすると、消された古い行が
 * 生き残って最新の行を押しのける。
 */
export function viewSql(def: ViewDef, tableOf: (datasetId: string) => string): string {
  if (def.sources.length === 0) throw new Error("ビューには元データセットが 1 件以上必要です");

  // 列の順番は元データセットごとに違ってよい（名前で合わせる）。
  const union = def.sources
    .map((id) => `select * from ${qid(tableOf(id))}`)
    .join("\n  union all by name\n  ");

  if (def.primaryKey.length === 0) return `select * from (\n  ${union}\n)`;

  const part = def.primaryKey.map(qid).join(", ");
  // resolveBy が無ければ順序を決める根拠が無い。その場合はどの行が残るか決まらないので、
  // 主キーだけで並べる（結果は安定するが「最新」ではない）。
  const order = (def.resolveBy.length > 0 ? def.resolveBy : def.primaryKey)
    .map((c) => `${qid(c)} desc`)
    .join(", ");

  const ranked = `select *, row_number() over (partition by ${part} order by ${order}) as __rn from (\n  ${union}\n)`;
  const deduped = `select * exclude (__rn) from (\n  ${ranked}\n) where __rn = 1`;
  if (!def.deleteColumn) return deduped;

  // 列の宣言型が boolean でも、物理列が VARCHAR（"false" など）のことがある。
  // try_cast なら両方とも読めて、読めない値は NULL になる。
  // **読めない値は「消さない」側に倒す** ―― 判断できない行を黙って落とすと、
  // 消えたことに誰も気づけない。残しておけば画面に出て人が気づく。
  return `select * from (\n  ${deduped}\n) where not coalesce(try_cast(${qid(def.deleteColumn)} as boolean), false)`;
}
