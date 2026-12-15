import type { AttributeType } from "@/lib/ontology/schema";

export type CompareOp =
  | "eq"
  | "ne"
  | "contains"
  | "includes"
  | "gt"
  | "lt"
  | "gte"
  | "lte"
  | "empty"
  | "notEmpty";

export const MULTI_SEP = ";";

export function multiValues(raw: unknown): string[] {
  return String(raw ?? "")
    .split(MULTI_SEP)
    .map((v) => v.trim())
    .filter((v) => v !== "");
}

export type CompareKind = "number" | "text";

export type KindOf = (attribute: string) => CompareKind | undefined;

export function kindOfType(type: AttributeType | undefined): CompareKind | undefined {
  if (type === undefined) return undefined;
  return type === "number" ? "number" : "text";
}

export function kindLookup(
  typed: readonly { name: string; type: AttributeType }[],
): KindOf {
  const m = new Map(typed.map((t) => [t.name, kindOfType(t.type)]));
  return (attribute) => m.get(attribute);
}

export function cmp(a: unknown, b: unknown, kind?: CompareKind): number {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  if (kind !== "text") {
    const na = Number(sa.replace(/,/g, ""));
    const nb = Number(sb.replace(/,/g, ""));
    if (sa !== "" && sb !== "" && Number.isFinite(na) && Number.isFinite(nb))
      return na === nb ? 0 : na < nb ? -1 : 1;
  }
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

export function compare(
  op: CompareOp,
  raw: unknown,
  value: unknown,
  kind?: CompareKind,
): boolean {
  const s = String(raw ?? "");
  switch (op) {
    case "ne":
      return cmp(raw, value, kind) !== 0;
    case "contains":
      return s.includes(String(value ?? ""));
    case "includes":
      return multiValues(s).includes(String(value ?? "").trim());
    case "gt":
      return cmp(raw, value, kind) > 0;
    case "lt":
      return cmp(raw, value, kind) < 0;
    case "gte":
      return cmp(raw, value, kind) >= 0;
    case "lte":
      return cmp(raw, value, kind) <= 0;
    case "empty":
      return s.trim() === "";
    case "notEmpty":
      return s.trim() !== "";
    default:
      return cmp(raw, value, kind) === 0;
  }
}

export type Condition = {
  attribute: string;
  op?: CompareOp;
  value?: string;
  valueAttribute?: string;
};

export type MatchMode = "all" | "any";

function matchesOne(
  attrs: Record<string, unknown>,
  c: Condition,
  kindOf?: KindOf,
): boolean {
  return compare(
    c.op ?? "eq",
    attrs[c.attribute],
    c.valueAttribute ? attrs[c.valueAttribute] : (c.value ?? ""),
    kindOf?.(c.attribute),
  );
}

export function matches(
  attrs: Record<string, unknown>,
  conditions: readonly Condition[],
  match: MatchMode = "all",
  kindOf?: KindOf,
): boolean {
  if (conditions.length === 0) return true;
  return match === "any"
    ? conditions.some((c) => matchesOne(attrs, c, kindOf))
    : conditions.every((c) => matchesOne(attrs, c, kindOf));
}

export function matchesAll(
  attrs: Record<string, unknown>,
  conditions: readonly Condition[],
  kindOf?: KindOf,
): boolean {
  return matches(attrs, conditions, "all", kindOf);
}

export type SqlFragment = { sql: string; params: string[] };

const asText = (e: string) => `cast(${e} as varchar)`;
export const asNum = (e: string) =>
  `try_cast(replace(trim(${asText(e)}), ',', '') as double)`;
export const asStr = (e: string) => `coalesce(${asText(e)}, '')`;

function cmpSql(
  l: string,
  r: string,
  op: "<" | ">" | "<=" | ">=" | "=" | "<>",
  kind?: CompareKind,
): string {
  if (kind === "text") return `trim(${asStr(l)}) ${op} trim(${asStr(r)})`;
  return (
    `case when ${asNum(l)} is not null and ${asNum(r)} is not null` +
    ` then ${asNum(l)} ${op} ${asNum(r)}` +
    ` else trim(${asStr(l)}) ${op} trim(${asStr(r)}) end`
  );
}

export function compareSql(
  left: string,
  right: string,
  op: CompareOp,
  kind?: CompareKind,
): string {
  switch (op) {
    case "empty":
      return `trim(${asStr(left)}) = ''`;
    case "notEmpty":
      return `trim(${asStr(left)}) <> ''`;
    case "ne":
      return cmpSql(left, right, "<>", kind);
    case "contains":
      return `contains(${asStr(left)}, ${asStr(right)})`;
    case "includes":
      return (
        `contains('${MULTI_SEP}' || trim(${asStr(left)}) || '${MULTI_SEP}', ` +
        `'${MULTI_SEP}' || trim(${asStr(right)}) || '${MULTI_SEP}')`
      );
    case "gt":
      return cmpSql(left, right, ">", kind);
    case "lt":
      return cmpSql(left, right, "<", kind);
    case "gte":
      return cmpSql(left, right, ">=", kind);
    case "lte":
      return cmpSql(left, right, "<=", kind);
    default:
      return cmpSql(left, right, "=", kind);
  }
}

export function conditionGroupsToSql(
  groups: readonly (readonly Condition[])[],
  quote: (column: string) => string,
  offset = 0,
  kindOf?: KindOf,
): SqlFragment {
  if (groups.length === 0) return { sql: "false", params: [] };
  const params: string[] = [];
  const parts = groups.map((g) => {
    const frag = conditionsToSql(g, quote, offset + params.length, "all", kindOf);
    params.push(...frag.params);
    return `(${frag.sql})`;
  });
  return { sql: parts.join(" or "), params };
}

export function matchesGroups(
  attrs: Record<string, unknown>,
  groups: readonly (readonly Condition[])[],
  kindOf?: KindOf,
): boolean {
  return groups.some((g) => matchesAll(attrs, g, kindOf));
}

export function conditionsToSql(
  conditions: readonly Condition[],
  quote: (column: string) => string,
  offset = 0,
  match: MatchMode = "all",
  kindOf?: KindOf,
): SqlFragment {
  const params: string[] = [];
  const rightOf = (c: Condition): string => {
    if (c.valueAttribute) return quote(c.valueAttribute);
    params.push(c.value ?? "");
    return `$${offset + params.length}`;
  };

  const parts = conditions.map((c) => {
    const op = c.op ?? "eq";
    const l = quote(c.attribute);
    const r = op === "empty" || op === "notEmpty" ? "" : rightOf(c);
    return compareSql(l, r, op, kindOf?.(c.attribute));
  });
  if (parts.length === 0) return { sql: "true", params };
  const joined = parts.map((p) => `(${p})`).join(match === "any" ? " or " : " and ");
  return { sql: joined, params };
}
