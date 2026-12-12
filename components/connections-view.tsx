"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plug,
  Play,
  Trash2,
  Eye,
  Loader2,
  Plus,
  Send,
  ArrowLeftRight,
  Pencil,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectOne } from "@/components/ui/pickers";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { StyledSelect } from "@/components/ui/styled-select";
import { WRITE_MODES, WRITE_MODE_ORDER, writeModeLabel } from "@/lib/datasets/write-modes";

/**
 * 画面が受け取る接続設定。
 *
 * 編集でそのまま書き戻せるよう、定義の中身をほぼそのまま持つ。
 * **ヘッダーの値だけは持たない**（名前だけ）―― 認証情報を職員のブラウザに
 * 配らないため。値はサーバに置いたまま引き継がれる。
 */
export type ConnectionRow = {
  id: string;
  label: string;
  source: {
    kind: "rest" | "file";
    dir: string;
    url: string;
    method: string;
    rowsPath: string;
    fields: string[];
    headerKeys: string[];
    literalKeys: string[];
  } | null;
  dataset: string;
  schedule: string;
  transaction: string;
  outbound: {
    kind: "rest" | "file";
    dir: string;
    format: "csv" | "xlsx";
    url: string;
    method: string;
    onDatasetUpdate: boolean;
    headerKeys: string[];
    literalKeys: string[];
  } | null;
};

/**
 * 接続の向き。**追加の最初に選ぶ。**
 *
 * 以前は受信の入力が常に出ていて、送信は下のチェックボックスだった。
 * そのため「こちらの表を外部へ送るだけ」を作りたい人が、使わない受信先を
 * 書かされていた。向きを先に選べば、要る入力だけが出る。
 */
type Dir = "in" | "out" | "both";

const DIR_LABELS: Record<Dir, string> = {
  in: "受信",
  out: "送信",
  both: "双方向",
};

/** 保存済みの接続がどちら向きか。`lib/ontology/schema.ts` の判定と対になる。 */
function dirOf(c: ConnectionRow): Dir {
  if (c.source && c.outbound) return "both";
  return c.source ? "in" : "out";
}

const SCHEDULE_LABELS: Record<string, string> = {
  manual: "手動",
  hourly: "1時間ごと",
  daily: "1日ごと",
};

type PreviewData = { columns: { name: string; type: string }[]; rows: Record<string, unknown>[] };

/**
 * 外部データ接続（外部システム連携）の設定画面。
 * 既存コネクションの一覧＋実行/削除と、ノーコードの接続追加フォーム（受信データのプレビュー付き）。
 */
export function ConnectionsView({
  connections,
  datasetNames,
}: {
  connections: ConnectionRow[];
  datasetNames: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [runMsg, setRunMsg] = useState<{ id: string; ok: boolean; msg: string } | null>(null);
  // 編集はフォームを作り直して始める（効果で state を入れ替えると、
  // 描画のあとにもう一度描画が走る）。key が変わるので初期値から組み直される
  const [editing, setEditing] = useState<ConnectionRow | null>(null);
  // いま開いている接続。既定は「何も開いていない」
  const [open, setOpen] = useState("");

  async function run(id: string) {
    setBusy(id);
    setRunMsg(null);
    try {
      const res = await fetch(`/api/connections/${id}/run`, { method: "POST" });
      const data = await res.json();
      if (data.ok) {
        const fired = Array.isArray(data.fired) && data.fired.length ? `／トリガー${data.fired.length}件発火` : "";
        setRunMsg({
          id,
          ok: true,
          msg: `${data.rowCount}件を同期（${writeModeLabel(data.transaction)}${data.created ? "・新規作成" : ""}）${fired}`,
        });
        router.refresh();
      } else {
        setRunMsg({ id, ok: false, msg: data.error ?? "同期に失敗しました" });
      }
    } finally {
      setBusy(null);
    }
  }

  async function send(id: string) {
    setBusy(id);
    setRunMsg(null);
    try {
      const res = await fetch(`/api/connections/${id}/send`, { method: "POST" });
      const data = await res.json();
      if (data.ok) {
        setRunMsg({ id, ok: true, msg: `${data.sent}件を外部システムへ送信しました（HTTP ${data.status}）` });
      } else {
        setRunMsg({ id, ok: false, msg: data.error ?? "送信に失敗しました" });
      }
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    setBusy(id);
    try {
      await fetch(`/api/connections/${id}`, { method: "DELETE" });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">外部データ接続</h1>
        <p className="text-sm text-muted-foreground mt-1">
          外部システムと連携します。受信（取り込む）・送信（送り出す）・双方向のいずれかを選べます。
        </p>
      </div>

      {connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          まだコネクションがありません。「接続を追加」から最初の連携を作成してください。
        </p>
      ) : (
        <ul className="space-y-2">
          {/*
            **接続を全部広げない。** 1 件あたり 4 行ほどあるので、連携が増えるほど
            画面が流れる。選んだ 1 件だけを開き、総数は選ぶところに出す。
          */}
          <li>
            <SelectOne
              label="開く接続"
              value={open}
              options={connections.map((c) => ({
                value: c.id,
                label: `${c.label}（${DIR_LABELS[dirOf(c)]}）`,
              }))}
              onChange={setOpen}
            />
          </li>
          {connections
            .filter((c) => c.id === open)
            .map((c) => (
            <li key={c.id}>
              <Card>
                <CardContent className="py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Plug className="size-4 text-primary" />
                    <span className="font-medium text-sm">{c.label}</span>
                    {c.source && (
                      <>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                          {SCHEDULE_LABELS[c.schedule] ?? c.schedule}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                          {writeModeLabel(c.transaction)}
                        </span>
                      </>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2 py-0.5 text-xs">
                      {dirOf(c) === "in" ? (
                        <Play className="size-3" />
                      ) : dirOf(c) === "out" ? (
                        <Send className="size-3" />
                      ) : (
                        <ArrowLeftRight className="size-3" />
                      )}
                      {DIR_LABELS[dirOf(c)]}
                    </span>
                    <div className="ml-auto flex gap-1">
                      {c.source && (
                        <Button size="sm" variant="outline" onClick={() => run(c.id)} disabled={busy === c.id}>
                          {busy === c.id ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
                          受信
                        </Button>
                      )}
                      {c.outbound && (
                        <Button size="sm" variant="outline" onClick={() => send(c.id)} disabled={busy === c.id}>
                          <Send className="size-4" /> 送信
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEditing(c)}
                        disabled={busy === c.id}
                      >
                        <Pencil className="size-4" /> 編集
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => remove(c.id)} disabled={busy === c.id}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground break-all">
                    {c.source && (
                      <>
                        受信: {c.source.kind === "file" ? `ファイル連携 ${c.source.dir}` : `${c.source.method} ${c.source.url}`}
                        {" → データセット「"}
                        {c.dataset}
                        {"」"}
                        <br />
                        取る項目:{" "}
                        {c.source.fields.length
                          ? c.source.fields.join("、")
                          : "受信した項目をすべて"}
                        {c.source.rowsPath && `／行の場所: ${c.source.rowsPath}`}
                        {c.source.headerKeys.length > 0 &&
                          `／ヘッダー: ${c.source.headerKeys.join("、")}（値は非表示）`}
                      </>
                    )}
                    {[...(c.source?.literalKeys ?? []), ...(c.outbound?.literalKeys ?? [])].length > 0 && (
                      <span className="mt-1 flex items-start gap-1 text-destructive">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                          {[...(c.source?.literalKeys ?? []), ...(c.outbound?.literalKeys ?? [])].join("、")}
                          {" の値が定義に直接書かれています。"}
                          定義は Git に残るので、環境変数名（valueFrom）に移し、
                          使われた値は発行元で作り直してください。
                        </span>
                      </span>
                    )}
                    {c.outbound && (
                      <>
                        <br />
                        送信: データセット「{c.dataset}」→{" "}
                        {c.outbound.kind === "file"
                          ? `ファイル書き出し ${c.outbound.dir}（${c.outbound.format.toUpperCase()}）`
                          : `${c.outbound.method} ${c.outbound.url}`}
                        {c.outbound.onDatasetUpdate && "（更新時に自動送信）"}
                      </>
                    )}
                  </div>
                  {runMsg?.id === c.id && (
                    <p className={cn("mt-2 text-xs", runMsg.ok ? "text-primary" : "text-destructive")}>
                      {runMsg.msg}
                    </p>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <AddConnection
        key={editing?.id ?? "new"}
        datasetNames={datasetNames}
        initial={editing}
        onDone={() => setEditing(null)}
      />
    </div>
  );
}

function AddConnection({
  datasetNames,
  initial,
  onDone,
}: {
  datasetNames: string[];
  /** 編集するときの既存設定（新規は null）。 */
  initial?: ConnectionRow | null;
  onDone: () => void;
}) {
  const router = useRouter();
  const editing = initial != null;
  const [open, setOpen] = useState(editing);
  const [label, setLabel] = useState(initial?.label ?? "");
  const [id, setId] = useState(initial?.id ?? "");
  const [url, setUrl] = useState(initial?.source?.url ?? "");
  const [method, setMethod] = useState(initial?.source?.method ?? "GET");
  const [rowsPath, setRowsPath] = useState(initial?.source?.rowsPath ?? "");
  // 取る項目は「、」「,」「空白」どれで区切ってもよい（人が書くので揃わない）
  const [fieldsText, setFieldsText] = useState((initial?.source?.fields ?? []).join("、"));
  const [headerKey, setHeaderKey] = useState("");
  const [headerEnv, setHeaderEnv] = useState("");
  const [dataset, setDataset] = useState(initial?.dataset ?? "");
  const [schedule, setSchedule] = useState(initial?.schedule ?? "manual");
  const [transaction, setTransaction] = useState(initial?.transaction ?? "replace");
  // 受信の種別（API か、ファイル連携か）
  const [srcKind, setSrcKind] = useState<"rest" | "file">(initial?.source?.kind ?? "rest");
  const [srcDir, setSrcDir] = useState(initial?.source?.dir ?? "");
  // **接続の向き。追加のときは未選択で始める**（選ぶまで入力項目を出さない）
  const [dir, setDir] = useState<Dir | "">(initial ? dirOf(initial) : "");
  const inOn = dir === "in" || dir === "both";
  const outOn = dir === "out" || dir === "both";
  // 送信設定（outbound・双方向）
  const [outKind, setOutKind] = useState<"rest" | "file">(initial?.outbound?.kind ?? "rest");
  const [outDir, setOutDir] = useState(initial?.outbound?.dir ?? "");
  const [outFormat, setOutFormat] = useState(initial?.outbound?.format ?? "csv");
  const [outUrl, setOutUrl] = useState(initial?.outbound?.url ?? "");
  const [outMethod, setOutMethod] = useState(initial?.outbound?.method ?? "POST");
  const [outOnUpdate, setOutOnUpdate] = useState(initial?.outbound?.onDatasetUpdate ?? false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "save">("");
  const [error, setError] = useState("");

  function draft() {
    return {
      id,
      label,
      // **選んだ向きの設定だけ送る。** 送信だけの接続に受信の設定を付けると、
      // 使われない宛先が定義に残り、やがて壊れたまま誰も気づかなくなる。
      ...(inOn
        ? {
            source:
              srcKind === "file"
                ? { kind: "file" as const, dir: srcDir }
                : {
                    kind: "rest" as const,
                    url,
                    method,
                    rowsPath,
                    fields: fieldsText
                      .split(/[,、\s]+/)
                      .map((f) => f.trim())
                      .filter((f) => f !== ""),
                    // 入力が無ければ空で送る。保存側が、保存済みのヘッダーをそのまま残す
                    headers: headerKey ? [{ key: headerKey, value: "", valueFrom: headerEnv }] : [],
                  },
          }
        : {}),
      dataset,
      schedule,
      transaction,
      ...(outOn
        ? {
            outbound:
              outKind === "file"
                ? {
                    kind: "file" as const,
                    dir: outDir,
                    format: outFormat,
                    onDatasetUpdate: outOnUpdate,
                  }
                : {
                    kind: "rest" as const,
                    url: outUrl,
                    method: outMethod,
                    headers: [],
                    onDatasetUpdate: outOnUpdate,
                  },
          }
        : {}),
    };
  }

  function validate(): boolean {
    // 編集では機械キーを変えさせない（入力も無効）ので、形は見ない。
    // ここで見ると、画面の外で作った定義を画面が拒んで保存できなくなる。
    // ハイフンを許すのも同じ理由 ―― defs には既にハイフン入りの id がある
    const idOk = editing || /^[a-z][a-z0-9_-]*$/.test(id);
    if (!label.trim() || !idOk || !dataset.trim()) {
      setError("同期名・機械キー（英小文字始まり）・取込先データセット名が必要です。");
      return false;
    }
    // URL を見るのは **API 接続のときだけ**。ファイル連携には URL が無い。
    // （以前は向きも種別も見ずに受信 URL を必須にしていたので、ファイル連携は
    //   画面から保存できなかった。）
    if (inOn && srcKind === "rest" && !/^https?:\/\//.test(url)) {
      setError("有効な受信 URL（http/https）を入力してください。");
      return false;
    }
    if (inOn && srcKind === "file" && !srcDir.trim()) {
      setError("受信の連携フォルダを入力してください。");
      return false;
    }
    if (outOn && outKind === "rest" && !/^https?:\/\//.test(outUrl)) {
      setError("有効な送信 URL（http/https）を入力してください。");
      return false;
    }
    if (outOn && outKind === "file" && !outDir.trim()) {
      setError("送信の書き出し先を入力してください。");
      return false;
    }
    return true;
  }

  async function doPreview() {
    if (!validate()) return;
    setBusy("preview");
    setError("");
    setPreview(null);
    try {
      const res = await fetch("/api/connections/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connection: draft() }),
      });
      const data = await res.json();
      if (data.ok) setPreview({ columns: data.columns, rows: data.rows });
      else setError(data.error ?? "プレビューに失敗しました");
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if ((headerKey && !headerEnv) || (!headerKey && headerEnv)) {
      setError("認証ヘッダは、名前と環境変数名の両方が要ります");
      return;
    }
    if (!validate()) return;
    setBusy("save");
    setError("");
    try {
      const res = await fetch("/api/defs/connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connection: draft() }),
      });
      if (!res.ok) {
        setError("保存に失敗しました（機械キー重複などをご確認ください）。");
        return;
      }
      setOpen(false);
      onDone();
      router.refresh();
    } finally {
      setBusy("");
    }
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> 接続を追加（ノーコード）
      </Button>
    );
  }

  // **向きを選ぶまで入力項目を出さない。**
  // 以前は受信の入力が全部出ていて、送信は一番下のチェックボックスだった。
  // そのため「送るだけ」を作りたい人が、使わない受信先を書かされていた。
  if (!dir) {
    return (
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="text-sm font-medium">接続の向きを選んでください</div>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ["in", Play, "受信", "外部システムから取り込んで、データセットに入れる"],
                ["out", Send, "送信", "こちらのデータセットを、外部システムへ送り出す"],
                ["both", ArrowLeftRight, "双方向", "取り込み、加工した結果を送り返す"],
              ] as const
            ).map(([v, Icon, title, desc]) => (
              <button
                key={v}
                type="button"
                onClick={() => setDir(v)}
                className="rounded-lg border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5"
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon className="size-4 text-primary" />
                  {title}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{desc}</span>
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setOpen(false);
              onDone();
            }}
          >
            キャンセル
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="pt-6 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">
            {editing ? `同期の編集: ${initial?.label}` : "同期の追加"}
          </span>
          <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-xs">
            {DIR_LABELS[dir]}
          </span>
          <Button size="sm" variant="ghost" onClick={() => setDir("")}>
            向きを選び直す
          </Button>
        </div>

        {/* 名前と機械キー。**向きによらず要る。**
            以前は「接続元（受信）」の中にあり、しかもファイル連携を選ぶと隠れていた
            ので、ファイル連携の接続は画面から作れなかった（保存時に名前が空で弾かれる）。 */}
        <Section title="この接続">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="同期名">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder='Sync for "Kintone"."Comments"' />
            </Field>
            <Field label="機械キー（英小文字）">
              {/* 編集では変えさせない。変えると別のファイルが作られ、元の定義が取り残される */}
              <Input
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="snake_case"
                disabled={editing}
              />
            </Field>
          </div>
        </Section>

        {/* 接続元（API かファイル連携か）。受信を選んだときだけ */}
        {inOn && (
        <Section title="接続元（受信）">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">取り込み方</span>
            <div className="w-56">
              <StyledSelect
                value={srcKind}
                onChange={(v) => setSrcKind(v as "rest" | "file")}
                options={[
                  ["rest", "API 接続（REST）"],
                  ["file", "ファイル連携（スクリプト）"],
                ]}
              />
            </div>
          </div>
          {srcKind === "file" && (
            <div className="space-y-2">
              <Field label="連携フォルダ（交換用の場所からの相対）">
                <Input value={srcDir} onChange={(e) => setSrcDir(e.target.value)} placeholder="kintone/in" />
              </Field>
              <p className="text-xs text-muted-foreground">
                外のスクリプトがここに CSV・TSV・Excel を置くと、受信で取り込みます。
                取り込めたファイルは <code className="rounded bg-muted px-1">_processed</code> へ
                <strong className="font-medium">移動</strong>します（消しません）
                ―― 置いたままだと次回また同じ行を読み、追記だと静かに二重になるためです。
                フォルダは交換用の場所の外を指せません。
              </p>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <Field label="メソッド">
              <Select value={method} onChange={setMethod} options={[["GET", "GET"], ["POST", "POST"]]} />
            </Field>
            <Field label="エンドポイント URL">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/api/records" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr]">
            <Field label="行配列の場所（任意・ドット区切り）">
              <Input value={rowsPath} onChange={(e) => setRowsPath(e.target.value)} placeholder="records" />
            </Field>
            <Field label="認証ヘッダ名（任意）">
              <Input value={headerKey} onChange={(e) => setHeaderKey(e.target.value)} placeholder="Authorization" />
            </Field>
            <Field label="値を読む環境変数名">
              <Input
                value={headerEnv}
                onChange={(e) => setHeaderEnv(e.target.value)}
                placeholder="FDEMOC_SECRET_JMA"
              />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">
            認証の値はここに書かず、<strong className="font-medium">環境変数の名前</strong>だけを書きます。
            接続定義は Git で管理されるので、値を書くと履歴に残り、あとから消しても残ります。
            値は <code className="rounded bg-muted px-1">.env.local</code> 等に置いてください
            （設定されていなければ、空のヘッダを送らずに接続を止めます）。
          </p>
          {editing && (initial.source?.headerKeys.length ?? 0) > 0 && (
            <p className="text-xs text-muted-foreground">
              保存済みのヘッダー「{initial.source?.headerKeys.join("、")}」は、値を画面に出さず
              そのまま引き継ぎます。入れ替えるときだけ、上に名前と値を入力してください。
            </p>
          )}
          <Field label="列にする項目（任意・空なら受信した項目をすべて）">
            <Input
              value={fieldsText}
              onChange={(e) => setFieldsText(e.target.value)}
              placeholder="id、name、updated_at"
            />
            <p className="text-xs text-muted-foreground mt-1">
              入れ子や使わない項目を列にしないための指定です。ここで挙げた項目が受信データに
              無いときは、空欄で埋めずに同期を止めます。プレビューで項目名を確かめられます。
            </p>
          </Field>
        </Section>
        )}

        {/* データセット */}
        <Section title={inOn ? "取込先データセット" : "送信元データセット"}>
          <Field
            label={
              inOn
                ? "データセット名（同名があれば更新／無ければ作成）"
                : "送るデータセット名"
            }
          >
            <Input value={dataset} onChange={(e) => setDataset(e.target.value)} placeholder="Kintone Comments" list="ds-names" />
            <datalist id="ds-names">
              {datasetNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
        </Section>

        {/* スケジュール・Transaction は受信の設定。送信だけなら出さない */}
        {inOn && (
        <Section title="スケジュール">
          <Select
            value={schedule}
            onChange={setSchedule}
            options={[["manual", "手動（Manually）"], ["hourly", "1時間ごと"], ["daily", "1日ごと"]]}
          />
          {schedule === "manual" && (
            <p className="text-xs text-muted-foreground">⚠ データセットは自動的に更新されません（実行ボタンで同期）。</p>
          )}
        </Section>

        )}

        {inOn && (
        <Section title="取込先への書き込み方">
          <div className="space-y-2">
            {WRITE_MODE_ORDER.map((m) => (
              <Radio
                key={m}
                checked={transaction === m}
                onChange={() => setTransaction(m)}
                title={WRITE_MODES[m].label}
                desc={WRITE_MODES[m].desc}
              />
            ))}
          </div>
        </Section>

        )}

        {/* 送信設定（outbound）。送信を選んだときだけ */}
        {outOn && (
        <Section title="送信設定（outbound）">
          <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">送り方</span>
                <div className="w-56">
                  <StyledSelect
                    value={outKind}
                    onChange={(v) => setOutKind(v as "rest" | "file")}
                    options={[
                      ["rest", "API へ送る（POST/PUT）"],
                      ["file", "ファイルに書き出す"],
                    ]}
                  />
                </div>
              </div>
              {outKind === "file" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="書き出し先（交換用の場所からの相対）">
                    <Input value={outDir} onChange={(e) => setOutDir(e.target.value)} placeholder="kintone/out" />
                  </Field>
                  <Field label="形式">
                    <StyledSelect
                      value={outFormat}
                      onChange={(v) => setOutFormat(v as "csv" | "xlsx")}
                      options={[
                        ["csv", "CSV"],
                        ["xlsx", "Excel"],
                      ]}
                    />
                  </Field>
                </div>
              )}
          </div>
          {outKind === "rest" && (
            <div className="space-y-3 pt-1">
              <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
                <Field label="メソッド">
                  <Select value={outMethod} onChange={setOutMethod} options={[["POST", "POST"], ["PUT", "PUT"]]} />
                </Field>
                <Field label="送信先 URL">
                  <Input value={outUrl} onChange={(e) => setOutUrl(e.target.value)} placeholder="https://example.com/api/receive" />
                </Field>
              </div>
              <p className="text-xs text-muted-foreground">
                データセットの全行を JSON で送ります。
              </p>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={outOnUpdate} onChange={(e) => setOutOnUpdate(e.target.checked)} />
            データセット更新時に自動送信（受信→加工→自動送信の連鎖）
          </label>
        </Section>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex gap-2">
          {inOn && (
            <Button size="sm" variant="outline" onClick={doPreview} disabled={busy !== ""}>
              {busy === "preview" ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
              プレビュー
            </Button>
          )}
          <Button size="sm" onClick={save} disabled={busy !== ""}>
            {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
            保存する
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setOpen(false);
              onDone();
            }}
          >
            キャンセル
          </Button>
        </div>

        {/* 受信データのプレビュー */}
        {preview && (
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">
              受信データのプレビュー（{preview.rows.length} 件表示 / {preview.columns.length} 列）
            </div>
            {preview.rows.length === 0 ? (
              <p className="text-xs text-muted-foreground">受信データがありません。</p>
            ) : (
              <div className="overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      {preview.columns.map((col) => (
                        <th key={col.name} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">
                          {col.name}
                          <span className="ml-1 text-muted-foreground">{col.type}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 20).map((row, i) => (
                      <tr key={i} className="border-t">
                        {preview.columns.map((col) => (
                          <td key={col.name} className="px-2 py-1.5 whitespace-nowrap max-w-[16rem] truncate">
                            {String(row[col.name] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-md border p-4">
      <div className="text-xs font-semibold text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1 text-sm block">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full h-9 rounded-md border bg-background px-2 text-sm"
    >
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function Radio({
  checked,
  onChange,
  title,
  desc,
}: {
  checked: boolean;
  onChange: () => void;
  title: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={cn(
        "flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors",
        checked ? "border-primary bg-primary/5" : "hover:bg-accent/40",
      )}
    >
      <span
        className={cn(
          "mt-0.5 size-4 shrink-0 rounded-full border-2",
          checked ? "border-primary bg-primary" : "border-muted-foreground",
        )}
      />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{desc}</span>
      </span>
    </button>
  );
}
