import { z } from "zod";
import { attributeType, defSource, type ObjectDef } from "@/lib/ontology/schema";
import { loadRegistry, saveObjectDefs } from "@/lib/defs/loader";
import { createIssue, listIssues } from "@/lib/issues/store";
import { MINDMAP_SYSTEM } from "./schema";

/**
 * 人が確認した下書きを、定義と課題に書き込む（server 専用）。
 *
 * 入力は提案そのものではなく **画面で確認・修正された結果**。
 * 提案を作る側（propose.ts）と書き込む側（ここ）を分けているのは、
 * 「機械が出したもの」と「人が通したもの」を型の上でも別にしておくため。
 *
 * 消さない方針を 2 つ置く:
 *  - マップから消えた属性は、定義からは消さない。属性を消すと、既に入っている
 *    値が読めなくなる。マップは打合せの記録で、実データの正本ではない。
 *  - 同じ課題は二度作らない。読み直すたびに同じ「聞けていないこと」が積み上がると、
 *    課題一覧そのものが読まれなくなる。
 */

const confirmedAttribute = z.object({
  nodeId: z.string().min(1),
  name: z
    .string()
    .min(1)
    .regex(/^[a-z_][a-z0-9_]*$/, "属性の機械キーは英小文字・数字・_ で、先頭は英字か _"),
  label: z.string().min(1),
  type: attributeType,
  description: z.string().optional(),
});

const confirmedLink = z.object({
  relationId: z.string().min(1),
  name: z
    .string()
    .min(1)
    .regex(/^[a-z_][a-z0-9_]*$/, "関係の機械キーは英小文字・数字・_ で、先頭は英字か _"),
  label: z.string().min(1),
  to: z.string().min(1),
  cardinality: z.enum(["one", "many"]).default("one"),
});

const confirmedObject = z.object({
  nodeId: z.string().min(1),
  type: z
    .string()
    .min(1)
    .regex(/^[a-z_][a-z0-9_]*$/, "型の機械キーは英小文字・数字・_ で、先頭は英字か _"),
  label: z.string().min(1),
  attributes: z.array(confirmedAttribute).default([]),
  links: z.array(confirmedLink).default([]),
});

const confirmedIssue = z.object({
  nodeId: z.string().min(1),
  title: z.string().min(1),
  body: z.string().default(""),
});

export const requirementImport = z.object({
  documentId: z.string().min(1),
  documentLabel: z.string().default(""),
  objects: z.array(confirmedObject).default([]),
  issues: z.array(confirmedIssue).default([]),
});
export type RequirementImport = z.infer<typeof requirementImport>;

export type ImportResult = {
  created: string[];
  updated: { type: string; addedAttributes: string[]; addedLinks: string[] }[];
  issuesCreated: number;
  issuesSkipped: number;
};

/** 課題の宛先。これで「もう作ってある」を判定するので、ノード id を必ず含める。 */
export const issueTarget = (nodeId: string) => `requirement:${nodeId}`;

export async function applyRequirementImport(
  input: RequirementImport,
): Promise<ImportResult> {
  const reg = await loadRegistry();
  const byNode = new Map<string, ObjectDef>();
  const byType = new Map<string, ObjectDef>();
  for (const o of reg.objects) {
    byType.set(o.type, o);
    if (o.source?.nodeId) byNode.set(o.source.nodeId, o);
  }

  const source = (nodeId: string, text: string) =>
    defSource.parse({
      system: MINDMAP_SYSTEM,
      documentId: input.documentId,
      documentLabel: input.documentLabel || undefined,
      nodeId,
      text,
    });

  const created: string[] = [];
  const updated: ImportResult["updated"] = [];
  const toWrite: ObjectDef[] = [];

  for (const o of input.objects) {
    // 更新と認めるのは「同じノードから作った型」だけ。
    // 機械キーが一致しただけで更新に倒すと、手で作った型やパイプラインが作った型を
    // 黙って乗っ取り、表示名と出所が書き換わる（実際に勘定科目が別物になった）。
    // しかも下書きの画面はそれを「新しい型」と表示しているので、人は気づけない。
    const existing = byNode.get(o.nodeId);
    const collision = existing ? undefined : byType.get(o.type);
    if (collision)
      throw new Error(
        `機械キー「${o.type}」は既に型「${collision.label}」が使っています。別のキーにしてください`,
      );

    const def: ObjectDef = existing
      ? { ...existing, label: o.label, source: source(o.nodeId, o.label) }
      : {
          type: o.type,
          label: o.label,
          attributes: [],
          links: [],
          source: source(o.nodeId, o.label),
        };

    const addedAttributes: string[] = [];
    for (const a of o.attributes) {
      // 属性も同じ。名前が当たっただけで更新すると、パイプラインが作った属性の
      // 表示名と出所が要件マップ由来に付け替わる（origin と出所が食い違う）
      const at = def.attributes.findIndex((x) => x.source?.nodeId === a.nodeId);
      if (at < 0 && def.attributes.some((x) => x.name === a.name))
        throw new Error(
          `型「${def.label}」には既に属性「${a.name}」があります。別のキーにしてください`,
        );
      const next = {
        name: a.name,
        label: a.label,
        type: a.type,
        origin: "requirement" as const,
        description: a.description,
        source: source(a.nodeId, a.label),
      };
      if (at >= 0) {
        // 既にある属性は表示名と説明だけ更新する。型は変えない ――
        // 入っている値の読み方が変わり、既存の計算や帳票が静かにずれる
        def.attributes[at] = { ...def.attributes[at], label: next.label, description: next.description, source: next.source };
      } else {
        def.attributes.push(next);
        addedAttributes.push(a.name);
      }
    }

    const addedLinks: string[] = [];
    for (const l of o.links) {
      if (def.links.some((x) => x.source?.nodeId === l.relationId)) continue;
      if (def.links.some((x) => x.name === l.name))
        throw new Error(
          `型「${def.label}」には既に関係「${l.name}」があります。別のキーにしてください`,
        );
      def.links.push({
        name: l.name,
        label: l.label,
        to: l.to,
        cardinality: l.cardinality,
        source: source(l.relationId, l.label),
      });
      addedLinks.push(l.name);
    }

    toWrite.push(def);
    if (existing) updated.push({ type: def.type, addedAttributes, addedLinks });
    else created.push(def.type);
  }

  // リンクの参照先が実在するかを、書く前にまとめて確かめる。
  // 書いてから壊れていると、画面もCIも「存在しない型を指した定義」で落ち続ける
  const willExist = new Set([...byType.keys(), ...toWrite.map((d) => d.type)]);
  for (const d of toWrite)
    for (const l of d.links)
      if (!willExist.has(l.to))
        throw new Error(`型「${d.type}」の関係「${l.label}」の参照先 ${l.to} がありません`);

  if (toWrite.length)
    await saveObjectDefs(
      toWrite,
      `要件マップ「${input.documentLabel || input.documentId}」から ${toWrite.length} 型を取り込み`,
    );

  // まだ聞けていないことを課題にする。同じノードのものは作り直さない
  const known = new Set((await listIssues()).map((i) => i.target));
  let issuesCreated = 0;
  let issuesSkipped = 0;
  for (const i of input.issues) {
    const target = issueTarget(i.nodeId);
    if (known.has(target)) {
      issuesSkipped++;
      continue;
    }
    await createIssue({ title: i.title, body: i.body, target });
    known.add(target);
    issuesCreated++;
  }

  return { created, updated, issuesCreated, issuesSkipped };
}
