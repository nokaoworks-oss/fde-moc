import type {
  AppEntry,
  AttributeType,
  ConnectionDef,
  DashboardDef,
  FieldKind,
  TileField,
} from "@/lib/ontology/schema";
import type { RowChange } from "@/lib/datasets/history";

export function entryTargetsOf(
  dashboards: readonly Pick<DashboardDef, "id" | "title" | "purpose" | "entry">[],
  datasetId: string,
): { id: string; title: string }[] {
  return dashboards
    .filter((d) => d.purpose === "entry" && d.entry?.dataset === datasetId)
    .map((d) => ({ id: d.id, title: d.title }));
}

export function replacingConnections(
  connections: readonly Pick<ConnectionDef, "id" | "label" | "dataset" | "transaction" | "source">[],
  datasetName: string,
): { id: string; label: string }[] {
  return connections
    .filter((c) => c.source && c.dataset === datasetName && c.transaction === "replace")
    .map((c) => ({ id: c.id, label: c.label }));
}

export function replaceWarning(
  datasetName: string,
  apps: readonly { id: string; title: string }[],
): string | null {
  if (apps.length === 0) return null;
  const names = apps.map((a) => `「${a.title}」`).join("、");
  return (
    `「${datasetName}」は業務アプリ${names}の入力先です。全置換で取り込むと、` +
    `全行が入れ替わり、画面から登録した行は消えます（取り消せません）。続けますか？`
  );
}

export function entrySetupWarnings(
  datasetName: string,
  replacing: readonly { id: string; label: string }[],
): string[] {
  if (replacing.length === 0) return [];
  const names = replacing.map((c) => `「${c.label}」`).join("、");
  return [
    `外部データ接続${names}は「${datasetName}」へ全置換で書き込みます。` +
      `取込のたびに全行が入れ替わるので、このアプリから登録した行は消えます。` +
      `追記か差分マージに変えると残ります。`,
  ];
}

export function kindForColumn(type: AttributeType): { kind: FieldKind; options: string[] } {
  switch (type) {
    case "number":
      return { kind: "number", options: [] };
    case "date":
      return { kind: "date", options: [] };
    case "boolean":
      return { kind: "dropdown", options: ["true", "false"] };
    default:
      return { kind: "text", options: [] };
  }
}

export type PlacedField = { title: string; width: "half" | "full"; field: TileField };

export function layoutFields(
  columns: readonly { name: string; type: AttributeType }[],
  keyColumn: string,
  keyMode: AppEntry["key"]["mode"],
): PlacedField[] {
  const base = { options: [] as string[], required: false, create: false };
  const out: PlacedField[] = [];
  for (const c of columns) {
    if (c.name === keyColumn) {
      out.push(
        keyMode === "auto"
          ? { title: c.name, width: "half", field: { ...base, kind: "recordNo" } }
          : { title: c.name, width: "half", field: { ...base, ...kindForColumn(c.type), column: c.name, required: true } },
      );
      continue;
    }
    const k = kindForColumn(c.type);
    out.push({ title: c.name, width: "half", field: { ...base, ...k, column: c.name } });
  }
  return out;
}

export const IMPORT_KEY = "(全行)";

export type EntryMeta = {
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
};

export function deriveMeta(changes: readonly RowChange[], key: string): EntryMeta | null {
  const imports = changes.filter((c) => c.key === IMPORT_KEY);
  const latestImport = imports[0];
  const mine = changes.filter(
    (c) => c.key === key && (!latestImport || c.at >= latestImport.at) && c.op !== "delete",
  );
  const inserts = mine.filter((c) => c.op === "insert");
  const created = inserts.length > 0 ? inserts[inserts.length - 1] : latestImport;
  const updated = mine[0] ?? latestImport;
  if (!created || !updated) return null;
  return {
    createdBy: created.actor,
    createdAt: created.at,
    updatedBy: updated.actor,
    updatedAt: updated.at,
  };
}
