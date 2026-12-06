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
  getDataset,
  type DatasetColumn,
} from "@/lib/datasets/store";
import { inferColumnType } from "@/lib/ingest/table";
import { applyMapping, describeMismatch, matchColumns } from "@/lib/ingest/columns";
import { recomputeDataset } from "@/lib/datasets/transform";
import { fireDatasetUpdated, type TriggerFireResult } from "@/lib/triggers/engine";
import { selectFields } from "@/lib/connections/select";
import { fetchExternal } from "@/lib/connections/outbound";

/**
 * 汎用データコネクション同期エンジン（server専用）。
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
async function fetchRows(source: ConnectorConfig): Promise<Row[]> {
  if (source.kind === "rest") {
    const headers = Object.fromEntries(source.headers.map((h) => [h.key, h.value]));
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
    return selectFields(rows, source.fields);
  }
  throw new Error("未対応のコネクタ種別です");
}

export type ConnectionPreview = { columns: DatasetColumn[]; rows: Row[] };

/** プレビュー: 取得結果を保存せずに返す（画面「受信データのプレビュー」用）。 */
export async function previewConnection(
  def: ConnectionDef,
  limit = 50,
): Promise<ConnectionPreview> {
  const rows = await fetchRows(def.source);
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
  const rows = await fetchRows(def.source);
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
    if (def.transaction === "append") await appendRows(existing.id, mapped);
    else await replaceImportedRows(existing.id, mapped);
    datasetId = existing.id;
  } else {
    const meta = await registerDataset({ name: def.dataset, columns, rows });
    datasetId = meta.id;
    created = true;
  }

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
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...Object.fromEntries(def.outbound.headers.map((h) => [h.key, h.value])),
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
