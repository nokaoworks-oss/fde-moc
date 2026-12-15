export type RelObject = {
  type: string;
  label: string;
  links: { name: string; label: string; to: string; cardinality: "one" | "many" }[];
  size?: { rows: number; columns: number };
};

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

  const out = selected.links.filter((l) => labelOf.has(l.to) && l.to !== selected.type);
  const rightTypes = [...new Set(out.map((l) => l.to))];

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
