import type { AttributeType, ObjectDef, RequirementMappingDef } from "@/lib/ontology/schema";
import type { MindDoc, MindNode } from "./schema";
import { sourceLabel } from "@/lib/format";
import { isSpecNodeId, specNodeId } from "./spec-map";

/**
 * 要件マップ → オントロジーの「下書き」を作る（純関数）。
 *
 * ここは提案しか作らない。**書き込みは一切しない**。
 * マップのノードは人が話した言葉で、しかも AI が生成したものが混ざりうる。
 * それを機械が型付けしてそのまま定義にすると、
 * 「AI が書いた文字列を AI が型付けして、誰も検証しないまま実装の唯一の真実になる」
 * という一番まずい状態になる。だから確定は必ず人が画面で行う。
 *
 * 読み替えの規約（何階層目が型か、どの語がどの型か）はコードに持たない。
 * 現場ごとに描き方が違うので defs/settings/requirement-mapping.json が持つ。
 *
 * 読まなかったノードは skipped に必ず残す。黙って捨てると
 * 「言ったのに入っていない」が起き、しかも誰も気づけない。
 */

export type ProposedAttribute = {
  nodeId: string;
  name: string;
  label: string;
  type: AttributeType;
  description?: string;
  /** 同じノードから作った属性が既にある（＝今回は更新になる）。 */
  existing: boolean;
};

export type ProposedLink = {
  relationId: string;
  name: string;
  label: string;
  /** 参照先のオブジェクト型（この提案の中の type）。 */
  to: string;
};

export type ProposedObject = {
  nodeId: string;
  type: string;
  label: string;
  attributes: ProposedAttribute[];
  links: ProposedLink[];
  existing: boolean;
  /**
   * 既にある型が、どの文書から生まれたか（人が読む名前）。
   *
   * 複数のヒアリングから 1 つのオントロジーに取り込むと、いま広げようとしている型が
   * **別の話から生まれたもの**であることに気づけない。同じ概念を広げているのか、
   * 別物を混ぜようとしているのかは人しか判断できないので、材料を出す。
   */
  from?: string;
  /**
   * 新規の提案だが、**同じ表示名の型が既にある**（別のヒアリングで作られた）。
   *
   * 2 つの打合せが同じ「お客様」に触れることは普通に起きる。ノード id が違うので
   * 機械には同じものだと判断できず、黙って別の型を作ると「お客様」が 2 つ並ぶ。
   * かといって名前が一致したら繋ぐのは危険（別部門の別物を混ぜる）。
   * **材料を出して人に選ばせる**ための印。
   *
   * 対象は **要件マップから生まれた型だけ**。パイプラインが作った型に合流させると、
   * その属性はパイプラインが埋められないので永久に空のまま残る
   * （「仕訳明細」という名前のノードから会計の型に属性が入り、値が入らなかった）。
   * ああいう型に属性を足すのはオントロジー画面の仕事 ―― あちらなら
   * パイプラインごと見えている。
   */
  sameLabelAs?: { type: string; label: string; from?: string };
};

export type ProposedIssue = {
  nodeId: string;
  title: string;
  /** ルートからの道筋。どの話の中で出たのかが分からないと確認に行けない。 */
  path: string[];
};

export type SkippedNode = { nodeId: string; text: string; reason: string };

/**
 * 図には無いが定義に残っている属性。
 *
 * 相手が仕様マップからノードを消して戻してきても、定義からは消さない（消すと
 * 既に入っている値が読めなくなる）。ただし黙っていると「要らないと言ったのに
 * 入っている」が起き、しかもどこにも現れない。**挙げるだけにして判断は人に残す。**
 */
export type OrphanAttribute = { type: string; label: string; name: string };

export type RequirementPackage = {
  objects: ProposedObject[];
  issues: ProposedIssue[];
  skipped: SkippedNode[];
  orphans: OrphanAttribute[];
};

/**
 * 表示名から機械キーの下書きを作る。
 *
 * 日本語を機械キーに直す一般解は無い（辞書が要る）。無理に当てるより、
 * 読める部分だけ使い、足りなければノード id から決める ―― 人が直せる下書きとして出す。
 * ノード id 由来にしておくと、同じマップを読み直したとき同じキーになる。
 */
export function machineKey(label: string, nodeId: string, prefix: string): string {
  const ascii = label
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (ascii !== "" && !/^\d/.test(ascii)) return ascii;
  return `${prefix}_${nodeId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toLowerCase()}`;
}

/** 同じ入れ物の中でキーが衝突しないようにする（後ろに連番を足す）。 */
function unique(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  for (let i = 2; ; i++) {
    const candidate = `${base}_${i}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
}

/** 表示名から型を推し量る。当たらなければ既定。あくまで下書き。 */
export function guessType(label: string, mapping: RequirementMappingDef): AttributeType {
  const text = label.normalize("NFKC").toLowerCase();
  for (const hint of mapping.typeHints) {
    if (hint.contains.some((w) => text.includes(w.normalize("NFKC").toLowerCase())))
      return hint.type;
  }
  return mapping.defaultAttributeType;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

type Walked = { node: MindNode; depth: number; path: string[] };

/** 木を平らにする（深さと道筋を持たせる）。 */
function walk(root: MindNode): Walked[] {
  const out: Walked[] = [];
  const rec = (node: MindNode, depth: number, path: string[]) => {
    out.push({ node, depth, path });
    const next = [...path, clean(node.text)];
    for (const child of node.children) rec(child, depth + 1, next);
  };
  rec(root, 0, []);
  return out;
}

/**
 * そのノード以下の文章を説明としてまとめる（属性より深い階層の使い道）。
 *
 * こちらが書き出した仕様マップの注記は取らない。あれは機械キーと型を人に見せるための
 * 注記であって、人が書いた説明ではない。取ると往復のたびに
 * 「order_date / 日付 / 必須」が説明として定義に書き戻される。
 */
function descriptionOf(node: MindNode): string | undefined {
  const noteOf = (n: MindNode) => (isSpecNodeId(n.id) ? undefined : n.note);
  const parts: string[] = [];
  const own = noteOf(node);
  if (own) parts.push(clean(own));
  const rec = (n: MindNode) => {
    for (const c of n.children) {
      const t = clean(c.text);
      if (t) parts.push(t);
      const cn = noteOf(c);
      if (cn) parts.push(clean(cn));
      rec(c);
    }
  };
  rec(node);
  const joined = parts.filter(Boolean).join(" / ");
  return joined === "" ? undefined : joined;
}

/**
 * マップから下書きを組み立てる。
 *
 * existing には今の定義を渡す。同じノードから作った型・属性が既にあれば
 * 「新規」ではなく「更新」として出す ―― 読み直すたびに同じ型が二重に生えるのを防ぐ。
 * 突き合わせの鍵は表示名ではなくノード id にする。名前は書き換えられるので鍵にできない。
 */
export function proposeFromMap(
  doc: MindDoc,
  mapping: RequirementMappingDef,
  existing: ObjectDef[] = [],
): RequirementPackage {
  const objects: ProposedObject[] = [];
  const issues: ProposedIssue[] = [];
  const skipped: SkippedNode[] = [];
  const takenTypes = new Set<string>();

  // 既に取り込んである型・属性を、出所のノード id で引けるようにする
  const knownObject = new Map<string, ObjectDef>();
  // ノード id → **定義に実際に入っている機械キー**。
  // 既存かどうかだけ覚えて名前を作り直すと、画面が「既存」と言いながら
  // 実在しないキーを出す（実際は received_on なのに attr_na1 と並んだ）。
  // 型のほうは既存のキーを使い回しているので、属性も同じにする。
  const knownAttribute = new Map<string, string>();
  for (const o of existing) {
    // 既にある型名は先に押さえる。あとから来る新規に横取りされると、
    // 同じ型名が 2 つ並んだ提案になる
    takenTypes.add(o.type);
    if (o.source?.nodeId) knownObject.set(o.source.nodeId, o);
    // こちらが書き出した仕様マップを読み直した場合も突き合わせる。
    // ここが無いと「仕様マップを書き出す → 直して取り込む」で全部が二重に生える
    knownObject.set(specNodeId.object(o.type), o);
    for (const a of o.attributes) {
      if (a.source?.nodeId) knownAttribute.set(a.source.nodeId, a.name);
      knownAttribute.set(specNodeId.attribute(o.type, a.name), a.name);
    }
  }

  // ノード id → その提案での型（関連線をリンクに直すのに要る）
  const typeOfNode = new Map<string, string>();

  const roots = [doc.root, ...doc.floating];
  const walked = roots.flatMap(walk);
  // 独立した木の中心は、主題（中心トピック）と同じ扱いで型にはしない。
  // ただし黙って捨てず、読まなかったものとして見せる
  for (const f of doc.floating) {
    const t = clean(f.text);
    if (t !== "")
      skipped.push({ nodeId: f.id, text: t, reason: "独立した木の中心なので型にしていません" });
  }

  if (mapping.attributeDepth <= mapping.objectDepth)
    throw new Error("属性の階層は、型の階層より深く指定してください");

  for (const { node, depth, path } of walked) {
    const text = clean(node.text);

    // 未チェックは「まだ聞けていないこと」。型・属性の判定とは独立に拾う
    if (mapping.issueFromUnchecked && node.checkbox === false && text !== "")
      issues.push({ nodeId: node.id, title: text, path });

    if (depth === 0) continue; // 中心トピックはマップの題名で、型ではない
    if (text === "") {
      skipped.push({ nodeId: node.id, text: "", reason: "文字が入っていません" });
      continue;
    }

    if (depth === mapping.objectDepth) {
      const known = knownObject.get(node.id);
      const type = known?.type ?? unique(machineKey(text, node.id, "obj"), takenTypes);
      typeOfNode.set(node.id, type);
      const twin = known
        ? undefined
        : existing.find((d) => clean(d.label) === text && d.source !== undefined);
      objects.push({
        nodeId: node.id,
        type,
        label: text,
        attributes: [],
        links: [],
        existing: known !== undefined,
        from: sourceLabel(known?.source),
        sameLabelAs: twin
          ? { type: twin.type, label: twin.label, from: sourceLabel(twin.source) }
          : undefined,
      });
      continue;
    }

    if (depth === mapping.attributeDepth) continue; // 下で親に紐づけて拾う
    if (depth > mapping.attributeDepth) continue; // 属性の説明として吸収済み

    skipped.push({
      nodeId: node.id,
      text,
      reason: `第${depth}階層は型にも属性にも割り当てられていません`,
    });
  }

  // 属性は「親がどの型か」が要るので、木をもう一度だけ辿る
  const objectByNode = new Map(objects.map((o) => [o.nodeId, o]));
  const attachAttributes = (node: MindNode, depth: number, ownerNodeId: string | null) => {
    const owner = depth === mapping.objectDepth ? node.id : ownerNodeId;
    if (depth === mapping.attributeDepth) {
      const target = owner ? objectByNode.get(owner) : undefined;
      const text = clean(node.text);
      if (target && text !== "") {
        const taken = new Set(target.attributes.map((a) => a.name));
        // 既にあるものは、定義に入っている名前をそのまま見せる（作り直さない）
        const known = knownAttribute.get(node.id);
        target.attributes.push({
          nodeId: node.id,
          name: known ?? unique(machineKey(text, node.id, "attr"), taken),
          label: text,
          type: guessType(text, mapping),
          description: descriptionOf(node),
          existing: known !== undefined,
        });
      }
      return; // これより深いノードは説明として吸収済み
    }
    for (const child of node.children) attachAttributes(child, depth + 1, owner);
  };
  for (const root of roots) attachAttributes(root, 0, null);

  // 関連線 → リンク。両端が型になっているものだけを採る
  for (const rel of doc.relations) {
    const to = typeOfNode.get(rel.to);
    const owner = objectByNode.get(rel.from);
    if (!to || !owner) {
      skipped.push({
        nodeId: rel.id,
        text: clean(rel.label ?? ""),
        reason: "関連線の両端が型になっていません",
      });
      continue;
    }
    const label = clean(rel.label ?? "") || to;
    const taken = new Set(owner.links.map((l) => l.name));
    owner.links.push({
      relationId: rel.id,
      name: unique(machineKey(label, rel.id, "link"), taken),
      label,
      to,
    });
  }

  // 読んだ図に出てこなかった既存属性を挙げる。対象は「この図から来た型」だけ
  // ―― 別のマップで作った型や手で作った型まで並べると、無関係な指摘で埋まる。
  const seen = new Set(walked.map((w) => w.node.id));
  const orphans: OrphanAttribute[] = [];
  for (const o of objects) {
    if (!o.existing) continue;
    const def = knownObject.get(o.nodeId);
    if (!def) continue;
    for (const a of def.attributes) {
      const fromThisMap =
        (a.source?.nodeId && seen.has(a.source.nodeId)) ||
        seen.has(specNodeId.attribute(def.type, a.name));
      const stillInMap = o.attributes.some((x) => x.name === a.name);
      if (!stillInMap && !fromThisMap && a.origin !== "requirement") continue;
      if (!stillInMap) orphans.push({ type: def.type, label: a.label, name: a.name });
    }
  }

  return { objects, issues, skipped, orphans };
}
