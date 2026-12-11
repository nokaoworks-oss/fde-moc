/**
 * 「選んだ型と、その ひとつ隣」の関係だけを並べる（オントロジー画面のマップ）。
 *
 * データの流れ（どこから作られたか）はここでは扱わない ―― それはデータ来歴
 * （lib/lineage）の仕事で、あちらはデータセット・パイプライン・ダッシュボードまで
 * 通して描く。この画面に要るのは「いまどの型を見ているか」と
 * 「その型が何とつながっているか」の 2 つだけ。
 *
 * 向きは定義どおり **参照する型 → 参照される型** に固定する。
 * レイアウトの都合で逆に引くと、同じリンクが来歴と反対を向き、
 * 画面を移った人には関係が反転して見える。
 */

export type RelObject = {
  type: string;
  label: string;
  links: { name: string; label: string; to: string; cardinality: "one" | "many" }[];
};

/** 列: 0 = この型を参照している型 / 1 = 選択中 / 2 = この型が参照している型。 */
export type RelNode = { id: string; depth: 0 | 1 | 2; label: string };
export type RelEdge = { id: string; from: string; to: string; label: string };

export type RelationGraph = {
  selected: RelObject;
  nodes: RelNode[];
  edges: RelEdge[];
};

const nodeId = (type: string) => `obj:${type}`;

const edgeLabel = (l: RelObject["links"][number]) =>
  l.cardinality === "many" ? `${l.label}（複数）` : l.label;

export function relationGraph(objects: RelObject[], selectedType?: string): RelationGraph | null {
  const selected = objects.find((o) => o.type === selectedType) ?? objects[0];
  if (!selected) return null;

  const labelOf = new Map(objects.map((o) => [o.type, o.label]));

  // 自分 → 相手（右）。定義に無い型を指しているリンクは描けないので外す。
  const out = selected.links.filter((l) => labelOf.has(l.to) && l.to !== selected.type);
  const rightTypes = [...new Set(out.map((l) => l.to))];

  // 相手 → 自分（左）。両方向あるものは右に寄せて、札を 2 枚に割らない。
  const incoming = objects.flatMap((o) =>
    o.type === selected.type
      ? []
      : o.links.filter((l) => l.to === selected.type).map((l) => ({ from: o.type, link: l })),
  );
  const leftTypes = [...new Set(incoming.map((x) => x.from))].filter(
    (t) => !rightTypes.includes(t),
  );

  const nodes: RelNode[] = [
    ...leftTypes.map((t) => ({ id: nodeId(t), depth: 0 as const, label: labelOf.get(t) as string })),
    { id: nodeId(selected.type), depth: 1 as const, label: selected.label },
    ...rightTypes.map((t) => ({ id: nodeId(t), depth: 2 as const, label: labelOf.get(t) as string })),
  ];

  const edges: RelEdge[] = [
    ...incoming.map((x) => ({
      id: `in:${x.from}:${x.link.name}`,
      from: nodeId(x.from),
      to: nodeId(selected.type),
      label: edgeLabel(x.link),
    })),
    ...out.map((l) => ({
      id: `out:${l.name}`,
      from: nodeId(selected.type),
      to: nodeId(l.to),
      label: edgeLabel(l),
    })),
    // 自分自身へのリンク（親子など）は札を増やさず輪で描く。
    ...selected.links
      .filter((l) => l.to === selected.type)
      .map((l) => ({
        id: `self:${l.name}`,
        from: nodeId(selected.type),
        to: nodeId(selected.type),
        label: edgeLabel(l),
      })),
  ];

  return { selected, nodes, edges };
}
