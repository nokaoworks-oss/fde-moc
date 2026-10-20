import { z } from "zod";
import { attributeType, defSource, type ObjectDef } from "@/lib/ontology/schema";
import { loadRegistry, saveObjectDefs, writePipelineDef } from "@/lib/defs/loader";
import {
  addDatasetColumns,
  getDatasetMeta,
  registerDataset,
  type DatasetColumn,
} from "@/lib/datasets/store";
import { generateId } from "@/lib/utils";
import { createIssue, listIssues } from "@/lib/issues/store";
import { MINDMAP_SYSTEM } from "./schema";
import { specNodeId } from "./spec-map";

/**
 * 人が確認した下書きを、定義と課題に書き込む（server 専用）。
 *
 * 入力は提案そのものではなく **画面で確認・修正された結果**。
 * 提案を作る側（propose.ts）と書き込む側（ここ）を分けているのは、
 * 「機械が出したもの」と「人が通したもの」を型の上でも別にしておくため。
 *
 * 消さない方針を 3 つ置く:
 *  - 出所（source）は **最初のものを変えない**。契約の根拠になるのは最初に聞いた話で、
 *    あとからこちらが渡した仕様図ではない。上書きすると、仕様マップを読み戻した瞬間に
 *    「この型はこの基盤が書き出した図から来た」ことになり、ヒアリングへの結びつきが消える。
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
  /**
   * 「既にあるこの型に足す」という **人の明示** 。
   *
   * 2 つの打合せが同じ「お客様」に触れることは普通に起きるが、ノード id が違うので
   * 機械には同じものだと判断できない。機械キーが一致しただけで繋ぐと、手で作った型や
   * 別部門の別物を黙って乗っ取る（実際に勘定科目が別物になった）。
   * かといって一律に拒否すると、2 つ目のヒアリングを既存の型に繋げられない。
   *
   * そこで **既定は拒否のまま**にして、繋ぐときだけ人がこの印を立てる。
   * 立てたときは属性と関係を足すだけで、表示名と出所は触らない
   * ―― その型の名前と出自は最初の話のもの。
   */
  attach: z.boolean().default(false),
});

const confirmedIssue = z.object({
  nodeId: z.string().min(1),
  title: z.string().min(1),
  body: z.string().default(""),
});

/**
 * 1 回の取込で作れる型の数。
 *
 * 型 1 つにつき、定義ファイル・空のデータセット（物理テーブル）・オブジェクト化の
 * 定義が増える。実測で 300 型を 1 回の呼び出しで作れ、70 秒かかった。
 * その間 **同じ作業空間の他の書き込みは順番待ち**になる（トランザクションは
 * DB ファイル単位で直列化しているため）。
 *
 * 打合せ 1 回のヒアリングに 100 を超える「もの」が出てくることはない。
 * 超えるのは入力の間違いか、わざとなので、そこで止める。
 */
const MAX_OBJECTS_PER_IMPORT = 100;

export const requirementImport = z.object({
  documentId: z.string().min(1),
  documentLabel: z.string().default(""),
  objects: z
    .array(confirmedObject)
    .max(MAX_OBJECTS_PER_IMPORT, `1 回に取り込める型は ${MAX_OBJECTS_PER_IMPORT} までです`)
    .default([]),
  issues: z.array(confirmedIssue).max(500, "1 回に登録できる課題は 500 までです").default([]),
});
export type RequirementImport = z.infer<typeof requirementImport>;

export type ImportResult = {
  created: string[];
  updated: { type: string; addedAttributes: string[]; addedLinks: string[] }[];
  issuesCreated: number;
  issuesSkipped: number;
  /** 新しい型に用意した入れ物（これがあるとすぐ値を入れられる）。 */
  prepared: { type: string; dataset: string; datasetId: string }[];
  /** 既にある入れ物に列を足したもの（更新で属性が増えたとき）。 */
  widened: { type: string; dataset: string; columns: string[] }[];
  /** 属性は増えたが、入れ物に足せなかったもの（理由付き）。 */
  unfillable: { type: string; attributes: string[]; reason: string }[];
};

/**
 * 新しい型に「値を入れる道」を一緒に用意する。
 *
 * 型と属性だけ作っても、この基盤でオブジェクトが生まれるのは
 * オブジェクト化パイプライン（入力はデータセット）だけなので、
 * **型はできたが 1 行も入れられない**状態になる。打合せの場で画面を動かすには、
 * 空の入れ物とオブジェクト化までが揃っている必要がある。
 *
 * 値は入れない。見本データを生成するのは「値の捏造をしない」に反する
 * ―― 入れるのは人で、入れた値だけが実データ。
 *
 * 主キーは専用の id 列にする。マップには「何で見分けるか」が書かれていないので、
 * 属性のどれかを鍵にすると推測になる（受付日付のような一意でない列を鍵にすると、
 * 2 行目を入れた瞬間に重複で止まり、打合せの場で原因が分からない）。
 * 本当の鍵が決まったらパイプライン画面で変えられる。
 */
const KEY_COLUMN = "id";

async function prepareContainer(
  def: ObjectDef,
): Promise<{ dataset: string; datasetId: string } | null> {
  // 属性が 1 つも無い型には入れ物を作らない。対応表が空になり、
  // オブジェクト化の定義（map は 1 件以上）が成立しない。
  // ヒアリングで「ものの名前だけ出て中身は後で」は普通に起きる。
  if (def.attributes.length === 0) return null;
  const columns: DatasetColumn[] = [
    { name: KEY_COLUMN, type: "string" },
    ...def.attributes.map((a) => ({ name: a.name, type: a.type })),
  ];
  const ds = await registerDataset({ name: def.label, columns, rows: [] });
  await writePipelineDef({
    kind: "objectify",
    id: generateId("pl_"),
    label: `${def.label}をオブジェクト化`,
    source: ds.id,
    target: def.type,
    targetLabel: def.label,
    idColumn: KEY_COLUMN,
    map: def.attributes.map((a) => ({ attribute: a.name, column: a.name, label: a.label })),
    linkMap: [],
  });
  return { dataset: ds.name, datasetId: ds.id };
}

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
    // こちらが書き出した仕様マップを読み直した場合も「同じもの」と認める。
    // ここが無いと、下書きの画面は「既存」と出すのに確定が衝突で落ちる
    // （画面と結果が食い違う ―― 一番避けたい形）。
    byNode.set(specNodeId.object(o.type), o);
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
    const matched = byNode.get(o.nodeId);
    // ノードで当たったのに違う機械キーを指定された＝画面と食い違っている。
    // 黙って既存の型を使うと、頼んだことと違うものが更新される
    if (matched && matched.type !== o.type)
      throw new Error(
        `ノード「${o.nodeId}」は既に型「${matched.label}」（${matched.type}）になっています`,
      );

    // 人が「この型に足す」と言った場合だけ、別のノードから既存の型に合流させる
    const attached = !matched && o.attach ? byType.get(o.type) : undefined;
    const existing = matched ?? attached;
    const collision = existing ? undefined : byType.get(o.type);
    if (collision)
      throw new Error(
        `機械キー「${o.type}」は既に型「${collision.label}」が使っています。` +
          `同じものなら「既にある型に足す」を選び、別物なら別のキーにしてください`,
      );
    if (o.attach && !existing)
      throw new Error(`「足す」と指定された型「${o.type}」が見つかりません`);
    // 合流先は要件マップから生まれた型だけ。パイプラインが作った型に足すと、
    // その属性はパイプラインが埋められないので永久に空のまま残る
    // （①で消した「属性はあるが値が入らない」状態を作り直すことになる）。
    if (attached && !attached.source)
      throw new Error(
        `型「${attached.label}」は要件マップから作られていないので、ここからは足せません。` +
          `オントロジー画面で属性を追加してください`,
      );

    const def: ObjectDef = existing
      ? attached
        ? // 合流は属性と関係を足すだけ。表示名と出所はその型の最初の話のものを残す
          { ...existing }
        : // 出所は書き換えない。空のときだけ入れる（手で作った型を図から触った場合）
          { ...existing, label: o.label, source: existing.source ?? source(o.nodeId, o.label) }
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
      const at = def.attributes.findIndex(
        (x) =>
          x.source?.nodeId === a.nodeId ||
          specNodeId.attribute(def.type, x.name) === a.nodeId,
      );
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
        def.attributes[at] = {
          ...def.attributes[at],
          label: next.label,
          description: next.description,
          source: def.attributes[at].source ?? next.source,
        };
      } else {
        def.attributes.push(next);
        addedAttributes.push(a.name);
      }
    }

    const addedLinks: string[] = [];
    for (const l of o.links) {
      if (
        def.links.some(
          (x) =>
            x.source?.nodeId === l.relationId ||
            specNodeId.link(def.type, x.name) === l.relationId,
        )
      )
        continue;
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

  // 新しい型には入れ物を用意する。更新は既存の入れ物に列を足す手段が無いので触らない
  // （足せない属性は結果で知らせる。黙って「入れられない属性」を残さない）。
  const prepared: ImportResult["prepared"] = [];
  const notPrepared: ImportResult["unfillable"] = [];
  for (const d of toWrite) {
    if (!created.includes(d.type)) continue;
    // 定義は既に書いてある。ここで例外を投げて要求全体を失敗にすると、
    // 利用者は「失敗した」と読むのに型だけ残る（一番あってはならない形）。
    // 作れなかった理由を返して、書けたものは書けたと伝える。
    try {
      const made = await prepareContainer(d);
      if (made) prepared.push({ type: d.type, ...made });
      else
        notPrepared.push({
          type: d.type,
          attributes: [],
          reason: "まだ属性が無いので入れ物を作れません。属性を足してから取り込み直してください",
        });
    } catch (e) {
      notPrepared.push({
        type: d.type,
        attributes: d.attributes.map((a) => a.name),
        reason: `入れ物を作れませんでした: ${e instanceof Error ? e.message : "原因不明"}`,
      });
    }
  }

  // 更新で属性が増えたときは、その型の入れ物に列を足して値を入れられるようにする。
  // 2 回目以降のヒアリングで属性が増えるのは例外ではないので、
  // 「属性はあるが入れる列が無い」を既定の結末にしない。
  const widened: ImportResult["widened"] = [];
  const unfillable: ImportResult["unfillable"] = [];
  for (const u of updated) {
    if (u.addedAttributes.length === 0) continue;
    const def = toWrite.find((d) => d.type === u.type);
    const pipes = reg.pipelines.filter((p) => p.kind === "objectify" && p.target === u.type);
    if (!def) continue;
    if (pipes.length === 0) {
      unfillable.push({
        type: u.type,
        attributes: u.addedAttributes,
        reason: "この型に値を入れる入れ物がありません",
      });
      continue;
    }
    if (pipes.length > 1) {
      // どれに足すべきか機械には決められない。推測で片方に足すと、
      // もう片方から来た行だけ値が入らない状態になる
      unfillable.push({
        type: u.type,
        attributes: u.addedAttributes,
        reason: `入れ物が ${pipes.length} つあるので、どれに足すか人が決めてください`,
      });
      continue;
    }
    const pipe = pipes[0];
    if (pipe.kind !== "objectify") continue;
    const meta = await getDatasetMeta(pipe.source);
    if (!meta) {
      unfillable.push({
        type: u.type,
        attributes: u.addedAttributes,
        reason: "入れ物のデータセットが見つかりません",
      });
      continue;
    }
    if (meta.pipelineId !== undefined) {
      unfillable.push({
        type: u.type,
        attributes: u.addedAttributes,
        reason: `「${meta.name}」は計算で作られているので列を足せません`,
      });
      continue;
    }
    const want = u.addedAttributes
      .map((n) => def.attributes.find((a) => a.name === n))
      .filter((a): a is NonNullable<typeof a> => a !== undefined);
    const { added } = await addDatasetColumns(pipe.source, want.map((a) => ({ name: a.name, type: a.type })));
    // 列を足しただけでは型に載らない。オブジェクト化の対応も広げる
    const mapped = new Set(pipe.map.map((m) => m.column));
    const nextMap = [
      ...pipe.map,
      ...want.filter((a) => !mapped.has(a.name)).map((a) => ({ attribute: a.name, column: a.name, label: a.label })),
    ];
    if (nextMap.length !== pipe.map.length)
      await writePipelineDef({ ...pipe, map: nextMap });
    if (added.length) widened.push({ type: u.type, dataset: meta.name, columns: added });
  }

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

  return {
    created,
    updated,
    issuesCreated,
    issuesSkipped,
    prepared,
    widened,
    unfillable: [...notPrepared, ...unfillable],
  };
}
