import type {
  ConnectionDef,
  ConnectorConfig,
  OntologyRegistry,
} from "@/lib/ontology/schema";
import {
  listDatasets,
  registerDataset,
  replaceImportedRows,
  appendRows,
  upsertRows,
  getDataset,
  type DatasetColumn,
} from "@/lib/datasets/store";
import { inferColumnType } from "@/lib/ingest/table";
import { applyMapping, describeMismatch, matchColumns } from "@/lib/ingest/columns";
import { recomputeDataset } from "@/lib/datasets/transform";
import { fireDatasetUpdated, type TriggerFireResult } from "@/lib/triggers/engine";
import { selectFields } from "@/lib/connections/select";
import { fetchExternal } from "@/lib/connections/outbound";
import { resolveHeadersForTenant } from "@/lib/connections/secrets";
import { pickupFiles, markProcessed, writeExport, type PickedFile } from "@/lib/exchange/io";
import { parseTable } from "@/lib/ingest/table";
import { docToCsv } from "@/lib/export/csv";
import type { ExportDoc } from "@/lib/export/types";
import { docToXlsx } from "@/lib/export/xlsx";

/**
 * 汎用外部データ接続同期エンジン（server専用）。
 *
 * 接続定義（defs/connections）に従って外部システムの API から行を取得し、取込先データセットへ
 * 同期する。何をどこへ同期するかはすべて defs から受け取り、特定システム名をコードに直書きしない。
 * コネクタ種別は判別ユニオン（今回は rest）で拡張する。
 */

type Row = Record<string, unknown>;

/** 受信JSONの1要素を行に正規化（オブジェクトはそのまま／ネストは表示用に文字列化）。 */
function normalizeRecord(rec: unknown): Row {
  if (rec && typeof rec === "object" && !Array.isArray(rec)) {
    const o: Row = {};
    for (const [k, v] of Object.entries(rec as Row)) {
      o[k] = v !== null && typeof v === "object" ? JSON.stringify(v) : v;
    }
    return o;
  }
  return { value: rec };
}

/** レスポンスJSONから行配列の場所を解決（"" = ルート／ドット区切りで潜る）。 */
function resolveRows(json: unknown, rowsPath: string): unknown[] {
  let cur: unknown = json;
  if (rowsPath) {
    for (const seg of rowsPath.split(".")) {
      cur =
        cur && typeof cur === "object"
          ? (cur as Record<string, unknown>)[seg]
          : undefined;
    }
  }
  return Array.isArray(cur) ? cur : [];
}

/** 受信行の和集合キー＋値から列（名前＋推定型）を決める。 */
function inferColumns(rows: Row[]): DatasetColumn[] {
  const names: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!names.includes(k)) names.push(k);
  return names.map((n) => ({
    name: n,
    type: inferColumnType(rows.map((r) => r[n])),
  }));
}

/** コネクタから行を取得する（今回は rest = 実際に HTTP 取得）。 */
/**
 * 受信した行と、拾ったファイル。
 *
 * ファイルは **ここでは動かさない**。取り込みが成功してから退避する
 * （プレビューでも拾うので、ここで動かすと「見ただけ」で消える）。
 */
type Fetched = { rows: Row[]; picked: PickedFile[] };

async function fetchRows(source: ConnectorConfig): Promise<Fetched> {
  if (source.kind === "rest") {
    const headers = await resolveHeadersForTenant(source.headers);
    let res: Response;
    try {
      res = await fetchExternal(source.url, { method: source.method, headers });
    } catch (e) {
      throw new Error(`接続に失敗しました: ${e instanceof Error ? e.message : "unknown"}`);
    }
    if (!res.ok) throw new Error(`取得に失敗しました（HTTP ${res.status}）`);
    const json = (await res.json().catch(() => null)) as unknown;
    if (json === null) throw new Error("レスポンスがJSONではありません");
    const rows = resolveRows(json, source.rowsPath).map(normalizeRecord);
    return { rows: selectFields(rows, source.fields), picked: [] };
  }
  // ファイル連携: 外のスクリプトが置いたファイルを拾う。
  // **拾うだけで、ここでは動かさない** ―― 取り込みが成功してから退避する
  // （失敗したのに退避すると、元のファイルが見つからなくなる）。
  const picked = await pickupFiles(source.dir);
  if (picked.length === 0) {
    throw new Error(`連携フォルダ「${source.dir}」に取り込めるファイルがありません`);
  }
  const rows: Row[] = [];
  for (const f of picked) {
    const table = parseTable(f.name, f.bytes);
    for (const r of table.rows) rows.push(normalizeRecord(r));
  }
  return { rows, picked };
}

export type ConnectionPreview = { columns: DatasetColumn[]; rows: Row[] };

/** プレビュー: 取得結果を保存せずに返す（画面「受信データのプレビュー」用）。 */
export async function previewConnection(
  def: ConnectionDef,
  limit = 50,
): Promise<ConnectionPreview> {
  // プレビューは取り込まないので、拾ったファイルは退避しない（見ただけで消えないように）
  if (!def.source) throw new Error("この接続に受信の設定がありません（送信のみ）");
  const { rows } = await fetchRows(def.source);
  return { columns: inferColumns(rows), rows: rows.slice(0, limit) };
}

export type ConnectionSendResult = { connection: string; dataset: string; sent: number; status: number };

export type ConnectionRunResult = {
  dataset: string;
  transaction: ConnectionDef["transaction"];
  rowCount: number;
  created: boolean;
  fired: TriggerFireResult[];
  sent: ConnectionSendResult[];
};

/**
 * 同期を実行: 取得 → 取込先データセットへ書き込み（snapshot=洗い替え / append=追記）
 * → 依存データセットを再計算 → dataset.updated トリガーを発火（取込→自動化の連鎖）。
 */
export async function runConnection(
  reg: OntologyRegistry,
  def: ConnectionDef,
): Promise<ConnectionRunResult> {
  // 送信だけの接続は受信できない。**黙って 0 件として扱わない** ――
  // 「受信データが0件」と出すと、相手のデータが空なのか設定が無いのか分からない。
  const source = def.source;
  if (!source) throw new Error("この接続に受信の設定がありません（送信のみ）");
  const { rows, picked } = await fetchRows(source);
  if (rows.length === 0) throw new Error("受信データが0件でした");
  const columns = inferColumns(rows);

  const existing = (await listDatasets()).find((d) => d.name === def.dataset);
  let datasetId: string;
  let created = false;
  if (existing) {
    if (existing.pipelineId !== undefined) {
      throw new Error("同名の派生データセットがあります（取込先にできません）");
    }
    // 受信側の項目名が変わったら、黙って空欄で埋めずに同期を止める。
    // ファイル取込と同じ規則（lib/ingest/columns）で名前合わせをする。
    const target = existing.columns.map((c) => c.name);
    const match = matchColumns(target, columns.map((c) => c.name));
    if (match.missing.length)
      throw new Error(`受信データの項目が「${def.dataset}」と一致しません。${describeMismatch(match)}`);
    const mapped = applyMapping(rows, match.pairs);
    // 書き込み方は取り込み画面と同じ 3 つ（`lib/datasets/write-modes.ts`）。
    // 片方の画面にしか無いと、同じ外部データを「取り込み」と「接続」の
    // どちらで入れたかで結果が変わる。
    if (def.transaction === "append") await appendRows(existing.id, mapped);
    else if (def.transaction === "merge") await upsertRows(existing.id, mapped);
    else await replaceImportedRows(existing.id, mapped);
    datasetId = existing.id;
  } else {
    const meta = await registerDataset({ name: def.dataset, columns, rows });
    datasetId = meta.id;
    created = true;
  }

  // 行が入ったので、拾ったファイルを退避する。**ここでやる** ――
  // 置いたままだと次回また同じ行を読み、追記だと静かに二重になる。
  // 連鎖再計算より前なのは、再計算が失敗しても行は既に入っているため
  // （退避しないまま再実行すると、やはり二重になる）。
  if (source.kind === "file") await markProcessed(source.dir, picked);

  // 派生データセットの連鎖再計算 → 更新された各データセットの dataset.updated を発火／自動送信
  const recomputed = await recomputeDataset(datasetId);
  const fired: TriggerFireResult[] = [];
  const sent: ConnectionSendResult[] = [];
  for (const dsId of new Set([datasetId, ...recomputed.map((r) => r.id)])) {
    fired.push(...(await fireDatasetUpdated(reg, dsId)));
    sent.push(...(await sendOnDatasetUpdated(reg, dsId))); // 受信→加工→自動送信の連鎖
  }

  return { dataset: datasetId, transaction: def.transaction, rowCount: rows.length, created, fired, sent };
}

/**
 * 送信を実行: バインド先データセットの全行を JSON で外部システムへ POST する（双方向の外向き）。
 * 手動「送信」・スケジュール・dataset.updated 連動の共通入口。
 */
export async function sendConnection(def: ConnectionDef): Promise<ConnectionSendResult> {
  if (!def.outbound) throw new Error("送信設定(outbound)がありません");
  const existing = (await listDatasets()).find((d) => d.name === def.dataset);
  if (!existing) throw new Error(`データセット「${def.dataset}」が見つかりません`);
  const ds = await getDataset(existing.id, 1_000_000);
  const rows = (ds?.rows ?? []).map((r) => {
    const o = { ...r };
    delete (o as Record<string, unknown>).__rowid; // 内部の行ID列は送らない
    return o;
  });
  if (def.outbound.kind === "file") {
    const cols = (ds?.meta.columns ?? []).map((c) => ({
      name: c.name,
      label: c.name,
      type: c.type,
    }));
    const doc: ExportDoc = {
      title: def.dataset,
      tables: [{ name: def.dataset, columns: cols, rows }],
    };
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
    const ext = def.outbound.format;
    const body = ext === "xlsx" ? docToXlsx(doc) : docToCsv(doc);
    await writeExport(def.outbound.dir, `${def.dataset}-${stamp}.${ext}`, body);
    // ファイルは書けたか書けなかったかしかない。HTTP の 200 に合わせておく
    return { connection: def.id, dataset: existing.id, sent: rows.length, status: 200 };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(await resolveHeadersForTenant(def.outbound.headers)),
  };
  let res: Response;
  try {
    res = await fetchExternal(def.outbound.url, {
      method: def.outbound.method,
      headers,
      body: JSON.stringify({ dataset: def.dataset, rows }),
    });
  } catch (e) {
    throw new Error(`送信に失敗しました: ${e instanceof Error ? e.message : "unknown"}`);
  }
  if (!res.ok) throw new Error(`送信に失敗しました（HTTP ${res.status}）`);
  return { connection: def.id, dataset: existing.id, sent: rows.length, status: res.status };
}

/** データセット更新イベント: そのデータセットをバインドし onDatasetUpdate な接続を自動送信する。 */
export async function sendOnDatasetUpdated(
  reg: OntologyRegistry,
  datasetId: string,
): Promise<ConnectionSendResult[]> {
  const all = await listDatasets();
  const name = all.find((d) => d.id === datasetId)?.name;
  if (!name) return [];
  const targets = reg.connections.filter(
    (c) => c.outbound?.onDatasetUpdate && c.dataset === name,
  );
  const out: ConnectionSendResult[] = [];
  for (const c of targets) out.push(await sendConnection(c));
  return out;
}
