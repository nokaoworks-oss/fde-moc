"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Paperclip, Plus, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TileField } from "@/lib/ontology/schema";
import { MULTI_SEP } from "@/lib/ontology/filter";
import {
  FIELD_INFO,
  attributeFits,
  attributeValueError,
  evalCalc,
  fieldInfo,
  fieldValueError,
  joinMulti,
  parseFiles,
  splitMulti,
  stringifyFiles,
} from "@/lib/dashboard/fields";

/**
 * 登録アプリの入力項目（部品パレットの「データ更新」）。
 *
 * 項目は入力先データセットの 1 つの列に結びつき、アプリは **1 つの記録** を開いて入力する
 * （上の一覧から選ぶか、新しい記録）。保存すると入力先のデータセットに書かれ、
 * オントロジー・業務アプリへ連鎖して反映される。
 * 種類ごとの性質は lib/dashboard/fields.ts に 1 か所で持ち、ここは描くだけ。
 */

/** 入力先の列（名前・型）。 */
export type ColumnInfo = { name: string; type: string };

export type EntryMeta = {
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
};

/** パレットの既定の幅。長い入力欄・見出し・罫線は全幅。 */
export const fieldDefaultWidth = (kind: TileField["kind"]): "half" | "full" =>
  ["textarea", "label", "rule", "group", "file", "checkbox", "radio"].includes(kind) ? "full" : "half";

/* ---------- 記録の状態（アプリで 1 つ） ---------- */

export type Session = {
  key: string | null; // null = 新しい記録
  values: Record<string, string>;
  /** 読んだときの姿。訂正の保存に添えて、先を越されていたら止める */
  revision: string;
  meta: EntryMeta | null;
  dirty: string[];
  saving: boolean;
  message: string;
  failed: boolean;
  errors: Record<string, string>;
  saved: number; // 保存した回数（記録の一覧を引き直す合図）
};

const EMPTY: Session = {
  key: null, values: {}, revision: "", meta: null, dirty: [], saving: false, message: "", failed: false, errors: {}, saved: 0,
};

export function useEntrySession(appId: string, onSaved: () => void) {
  const [session, setSession] = useState<Session>(EMPTY);
  const patch = useCallback(
    (p: Partial<Session> | ((c: Session) => Partial<Session>)) =>
      setSession((cur) => ({ ...cur, ...(typeof p === "function" ? p(cur) : p) })),
    [],
  );

  const setValue = useCallback(
    (column: string, v: string) =>
      patch((c) => ({
        values: { ...c.values, [column]: v },
        dirty: c.dirty.includes(column) ? c.dirty : [...c.dirty, column],
        errors: Object.fromEntries(Object.entries(c.errors).filter(([k]) => k !== column)),
        message: "",
      })),
    [patch],
  );

  const select = useCallback(
    async (key: string | null, note = "") => {
      if (key === null) {
        patch((c) => ({ ...EMPTY, saved: c.saved, message: note }));
        return;
      }
      const res = await fetch(`/api/dashboard/records?app=${encodeURIComponent(appId)}&key=${encodeURIComponent(key)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        patch({ message: data.error ?? "記録を開けませんでした", failed: true });
        return;
      }
      patch({ key, values: data.values, revision: data.revision, meta: data.meta ?? null, dirty: [], errors: {}, message: note, failed: false });
    },
    [appId, patch],
  );

  const save = useCallback(
    async (required: { column: string }[]) => {
      const cur = session;
      // 新しい記録は、必須の入力欄が空なら送らない。訂正は、触った項目だけ見る
      const missing = required.filter((r) => (cur.values[r.column] ?? "").trim() === "" && (cur.key === null || cur.dirty.includes(r.column)));
      if (missing.length > 0) {
        patch({
          failed: true,
          message: `必須です: ${missing.map((m) => m.column).join("、")}`,
          errors: Object.fromEntries(missing.map((m) => [m.column, "必須です"])),
        });
        return;
      }
      if (cur.key !== null && cur.dirty.length === 0) {
        patch({ failed: false, message: "変更がありません" });
        return;
      }
      // 直した項目だけ送る（開いただけの項目を書き戻して、他の人の変更を巻き戻さない）。
      // 新しい記録は、入力した項目と、必須の項目
      const columns = cur.key === null ? Array.from(new Set([...cur.dirty, ...required.map((r) => r.column)])) : cur.dirty;
      const values = Object.fromEntries(columns.map((k) => [k, cur.values[k] ?? ""]));
      patch({ saving: true, message: "", failed: false });
      try {
        const res = await fetch("/api/dashboard/records", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ app: appId, key: cur.key ?? undefined, values, baseRevision: cur.key === null ? undefined : cur.revision }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          patch({
            saving: false, failed: true,
            message: data.stale ? `${data.error}。記録を開き直してください` : (data.error ?? "保存に失敗しました"),
            errors: (data.errors as Record<string, string>) ?? {},
          });
          return;
        }
        await select(data.key as string, data.created ? `新しい記録を登録しました（${data.key}）` : "更新しました");
        patch((c) => ({ saving: false, saved: c.saved + 1 }));
        onSaved();
      } catch (e) {
        patch({ saving: false, failed: true, message: e instanceof Error ? e.message : "保存に失敗しました" });
      }
    },
    [session, appId, patch, select, onSaved],
  );

  return { session, setValue, select, save };
}

/* ---------- 記録の一覧（選ぶ）と保存 ---------- */

type Listed = { id: string; attrs: Record<string, unknown> };
const LIST_LIMIT = 50;
const asText = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export function RecordPanel({
  type,
  columns,
  attributeOf,
  session,
  onSelect,
  onSave,
}: {
  /** 一覧に出すオントロジーの型。無ければ（オブジェクト化が未設定）一覧は出さない */
  type: string | null;
  columns: ColumnInfo[];
  attributeOf: Record<string, string>;
  session: Session;
  onSelect: (key: string | null) => void;
  onSave: () => void;
}) {
  const [list, setList] = useState<Listed[]>([]);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!type) return;
    let live = true;
    fetch(`/api/objects?type=${encodeURIComponent(type)}&limit=${LIST_LIMIT}`)
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!live) return;
        if (!ok) return setLoadError(body.error ?? "記録の一覧を読めませんでした");
        setLoadError("");
        setList(body.objects ?? []);
        setTotal(body.total ?? 0);
      })
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : "記録の一覧を読めませんでした"));
    return () => {
      live = false;
    };
  }, [type, session.saved]);

  // 表は主役にしすぎない: 先頭の数列だけ（全部の列は選んだ記録のフォームで見る）
  const shown = columns.slice(0, 5);

  return (
    <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">記録</span>
        {type && !loadError && <span className="text-xs text-muted-foreground">全 {total} 件</span>}
        <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => onSelect(null)}>
          <Plus className="size-3.5" /> 新しい記録
        </Button>
        <Button size="sm" onClick={onSave} disabled={session.saving} className="ml-auto h-8 gap-1.5">
          {session.saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          {session.key === null ? "登録する" : "更新する"}
        </Button>
      </div>
      {(session.message || loadError) && (
        <div
          role={session.failed || loadError ? "alert" : "status"}
          className={"text-xs " + (session.failed || loadError ? "text-destructive" : "text-muted-foreground")}
        >
          {loadError || session.message}
        </div>
      )}
      {type && !loadError && (
        <div className="max-h-48 overflow-auto rounded border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted/60 text-left">
              <tr>
                {shown.map((c) => (
                  <th key={c.name} className="whitespace-nowrap px-2 py-1 font-medium">{c.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.length === 0 && (
                <tr>
                  <td colSpan={Math.max(shown.length, 1)} className="px-2 py-3 text-center text-muted-foreground">
                    まだ記録がありません
                  </td>
                </tr>
              )}
              {list.map((o) => (
                <tr
                  key={o.id}
                  onClick={() => onSelect(o.id)}
                  className={"cursor-pointer border-t hover:bg-accent " + (session.key === o.id ? "bg-accent" : "")}
                >
                  {shown.map((c) => (
                    <td key={c.name} className="max-w-48 truncate whitespace-nowrap px-2 py-1">
                      {asText(o.attrs[attributeOf[c.name] ?? c.name])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {type && !loadError && total > list.length && (
        <div className="text-[11px] text-muted-foreground">先頭 {list.length} 件を表示しています（全 {total} 件）</div>
      )}
    </div>
  );
}

/* ---------- 入力項目 1 つ ---------- */

const when = (iso: string): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("ja-JP");
};

function metaText(kind: TileField["kind"], session: Session): string {
  if (session.key === null) return "保存すると決まります";
  if (kind === "recordNo") return session.key;
  const m = session.meta;
  if (!m) return "（履歴がありません）"; // 履歴を残す前に入った行。作成者を作らない
  switch (kind) {
    case "creator": return m.createdBy || "（不明）";
    case "createdAt": return when(m.createdAt) || "（不明）";
    case "updater": return m.updatedBy || "（不明）";
    case "updatedAt": return when(m.updatedAt) || "（不明）";
    default: return "";
  }
}

const CONTROL = "h-8 w-full rounded-md border bg-background px-2 text-sm";

export function FieldWidget({
  title,
  field,
  column,
  session,
  onChange,
}: {
  title: string;
  field: TileField;
  /** 結びつけた入力先の列。まだ作られていない項目は undefined */
  column?: ColumnInfo;
  session: Session;
  onChange: (value: string) => void;
}) {
  const info = fieldInfo(field.kind);
  const value = column ? (session.values[column.name] ?? "") : "";
  const choices = field.options;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  // 画面での書式の検証は親切のため。サーバーが必ず検証し直す
  const problem =
    (column ? session.errors[column.name] : undefined) ??
    (value !== "" && info.binds
      ? (column ? attributeValueError(column.type as never, undefined, value) : undefined) ??
        fieldValueError(field.kind, value)
      : undefined);

  // 部品（値を持たない）
  if (field.kind === "label") return <div className="text-sm font-semibold">{title}</div>;
  if (field.kind === "rule") return <hr className="my-2 border-border" />;
  if (field.kind === "space") return <div className="h-8" aria-hidden />;
  if (field.kind === "group")
    return <div className="border-b pb-1 text-sm font-semibold text-muted-foreground">{title}</div>;

  const head = (
    <div className="mb-1 text-xs font-medium text-muted-foreground">
      {title}
      {field.required && <span className="ml-0.5 text-destructive">*</span>}
    </div>
  );

  let body: React.ReactNode;
  if (info.group === "record") {
    body = <div className="rounded-md bg-muted/40 px-2 py-1.5 text-sm text-muted-foreground">{metaText(field.kind, session)}</div>;
  } else if (field.kind === "calc") {
    const n = field.calc ? evalCalc(field.calc, session.values) : undefined;
    body = (
      <div className="rounded-md bg-muted/40 px-2 py-1.5 text-sm tabular-nums">
        {n === undefined ? <span className="text-muted-foreground">（計算できません）</span> : n.toLocaleString()}
      </div>
    );
  } else if (!column) {
    body = (
      <div className="rounded-md border border-dashed px-2 py-1.5 text-xs text-muted-foreground">
        保存すると、入力先に項目「{title}」が追加されます
      </div>
    );
  } else if (field.kind === "textarea") {
    body = (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
      />
    );
  } else if (field.kind === "radio") {
    body = (
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {choices.map((c) => (
          <label key={c} className="flex items-center gap-1.5 text-sm">
            <input type="radio" name={`${column.name}-${title}`} checked={value === c} onChange={() => onChange(c)} />
            {c}
          </label>
        ))}
        {value !== "" && (
          <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => onChange("")}>
            選択を外す
          </button>
        )}
      </div>
    );
  } else if (field.kind === "checkbox") {
    const on = splitMulti(value);
    body = (
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {choices.map((c) => (
          <label key={c} className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={on.includes(c)}
              onChange={(e) => onChange(joinMulti(e.target.checked ? [...on, c] : on.filter((x) => x !== c)))}
            />
            {c}
          </label>
        ))}
      </div>
    );
  } else if (field.kind === "multiselect") {
    const on = splitMulti(value);
    body = (
      <select
        multiple
        value={on}
        onChange={(e) => onChange(joinMulti(Array.from(e.target.selectedOptions, (o) => o.value)))}
        className="w-full rounded-md border bg-background px-2 py-1 text-sm"
        size={Math.min(Math.max(choices.length, 2), 5)}
      >
        {choices.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
    );
  } else if (field.kind === "dropdown") {
    body = (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={CONTROL}>
        <option value="">（未選択）</option>
        {choices.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
    );
  } else if (field.kind === "file") {
    const files = parseFiles(value);
    const upload = async (list: FileList | null) => {
      if (!list || list.length === 0) return;
      setUploading(true);
      setUploadError("");
      let next = files;
      try {
        for (const f of Array.from(list)) {
          const fd = new FormData();
          fd.set("file", f);
          const res = await fetch("/api/files", { method: "POST", body: fd });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            setUploadError(`${f.name}: ${data.error ?? "アップロードに失敗しました"}`);
            break;
          }
          next = [...next, data];
        }
      } finally {
        setUploading(false);
        onChange(stringifyFiles(next));
      }
    };
    body = (
      <div className="space-y-1.5">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs hover:bg-accent">
          {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Paperclip className="size-3.5" />}
          ファイルを選ぶ（1 つ 10MB まで）
          <input type="file" multiple className="sr-only" disabled={uploading} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
        </label>
        {files.map((f) => (
          <div key={f.id} className="flex items-center gap-2 text-xs">
            <a href={`/api/files/${f.id}`} className="min-w-0 truncate text-primary hover:underline">{f.name}</a>
            <span className="text-muted-foreground">{f.size.toLocaleString()} B</span>
            <button
              type="button"
              className="text-muted-foreground hover:text-destructive"
              aria-label={`${f.name}を外す`}
              onClick={() => onChange(stringifyFiles(files.filter((x) => x.id !== f.id)))}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {uploadError && <div role="alert" className="text-xs text-destructive">{uploadError}</div>}
      </div>
    );
  } else if (field.kind === "link") {
    body = (
      <div className="space-y-1">
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://" className="h-8 text-sm" />
        {value !== "" && !fieldValueError("link", value) && (
          <a href={value} target="_blank" rel="noopener noreferrer" className="block truncate text-xs text-primary hover:underline">
            {value}
          </a>
        )}
      </div>
    );
  } else {
    const type =
      field.kind === "number" ? "number" : field.kind === "date" ? "date" : field.kind === "time" ? "time" : field.kind === "datetime" ? "datetime-local" : "text";
    body = (
      <Input
        type={type}
        step={field.kind === "number" ? "any" : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 text-sm"
      />
    );
  }

  return (
    // 入力欄の中のドラッグ（文字の選択）で、ウィジェットごと動かさない
    <div onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      {head}
      {body}
      {problem && (
        <div role="alert" className="mt-1 text-xs text-destructive">{problem}</div>
      )}
    </div>
  );
}

/* ---------- 設定（右の列） ---------- */

const NEW_COLUMN = "__new";

function Operand({
  value,
  numeric,
  onChange,
  label,
}: {
  value: string;
  numeric: ColumnInfo[];
  onChange: (v: string) => void;
  label: string;
}) {
  const isColumn = numeric.some((a) => a.name === value);
  return (
    <div className="flex gap-1">
      <select
        aria-label={label}
        value={isColumn ? value : "__lit"}
        onChange={(e) => onChange(e.target.value === "__lit" ? "0" : e.target.value)}
        className="h-8 min-w-0 flex-1 rounded-md border bg-background px-1 text-xs"
      >
        {numeric.map((a) => (
          <option key={a.name} value={a.name}>{a.name}</option>
        ))}
        <option value="__lit">数値を入力</option>
      </select>
      {!isColumn && (
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-16 text-xs" aria-label={`${label}の数値`} />
      )}
    </div>
  );
}

export function FieldSettings({
  title,
  field,
  columns,
  keyColumn,
  keyAuto,
  onChange,
}: {
  title: string;
  field: TileField;
  columns: ColumnInfo[];
  keyColumn: string;
  /** 主キーが自動採番か（自動採番の主キーには入力欄を結びつけられない） */
  keyAuto: boolean;
  onChange: (next: TileField) => void;
}) {
  const info = fieldInfo(field.kind);
  const fitting = columns.filter(
    (c) => attributeFits(field.kind, c as never) && !(keyAuto && c.name === keyColumn),
  );
  const numeric = columns.filter((c) => c.type === "number");
  const set = (p: Partial<TileField>) => onChange({ ...field, ...p });

  return (
    <div className="space-y-3">
      <div className="grid gap-1">
        <span className="text-xs text-muted-foreground">項目の種類</span>
        <div className="flex h-8 items-center rounded-md border bg-background px-2 text-sm">{info.label}</div>
      </div>

      {info.binds && (
        <div className="grid gap-1">
          <span className="text-xs text-muted-foreground">結びつける項目（入力先の列）</span>
          <select
            value={field.create ? NEW_COLUMN : (field.column ?? NEW_COLUMN)}
            onChange={(e) =>
              e.target.value === NEW_COLUMN
                ? set({ create: true, column: undefined })
                : set({ create: false, column: e.target.value })
            }
            className="h-8 rounded-md border bg-background px-2 text-sm"
          >
            <option value={NEW_COLUMN}>＋ 新しい項目として作る</option>
            {fitting.map((c) => (
              <option key={c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
          <p className="text-[11px] text-muted-foreground">
            {field.create
              ? `保存すると、入力先に項目「${title.trim() || "（タイトル）"}」が追加されます。値は登録で入ります。`
              : "結びつけた項目に、この画面から値を書き込みます。"}
          </p>
        </div>
      )}

      {info.choice && (
        <div className="grid gap-1">
          <span className="text-xs text-muted-foreground">選択肢（1 行に 1 つ）</span>
          <textarea
            value={field.options.join("\n")}
            onChange={(e) => set({ options: e.target.value.split("\n") })}
            rows={4}
            className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
          />
          <p className="text-[11px] text-muted-foreground">選択肢に「{MULTI_SEP}」は使えません。</p>
        </div>
      )}

      {field.kind === "calc" && (
        <div className="grid gap-1">
          <span className="text-xs text-muted-foreground">計算式（保存はせず、表示だけします）</span>
          <Operand label="左辺" numeric={numeric} value={field.calc?.left ?? numeric[0]?.name ?? "0"} onChange={(left) => set({ calc: { left, op: field.calc?.op ?? "+", right: field.calc?.right ?? "1" } })} />
          <select
            aria-label="演算"
            value={field.calc?.op ?? "+"}
            onChange={(e) => set({ calc: { left: field.calc?.left ?? numeric[0]?.name ?? "0", op: e.target.value as "+", right: field.calc?.right ?? "1" } })}
            className="h-8 rounded-md border bg-background px-2 text-sm"
          >
            {(["+", "-", "*", "/", "//"] as const).map((o) => (
              <option key={o} value={o}>{{ "+": "＋ 足す", "-": "－ 引く", "*": "× 掛ける", "/": "÷ 割る", "//": "÷ 割る（切り捨て）" }[o]}</option>
            ))}
          </select>
          <Operand label="右辺" numeric={numeric} value={field.calc?.right ?? "1"} onChange={(right) => set({ calc: { left: field.calc?.left ?? numeric[0]?.name ?? "0", op: field.calc?.op ?? "+", right } })} />
          {numeric.length === 0 && <p className="text-[11px] text-muted-foreground">数値の項目がありません（数値を入力できます）。</p>}
        </div>
      )}

      {info.binds && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={field.required} onChange={(e) => set({ required: e.target.checked })} />
          必須にする
        </label>
      )}
    </div>
  );
}

/** パレットに並べる項目。値・部品は 1 つの並び（種類の並び順のまま）、記録の情報は別の見出し。 */
export function fieldPaletteGroups() {
  return [
    { group: "main", label: "", items: FIELD_INFO.filter((i) => i.group !== "record") },
    { group: "record", label: "システム項目", items: FIELD_INFO.filter((i) => i.group === "record") },
  ];
}
