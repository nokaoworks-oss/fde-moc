"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Table as TableIcon,
  Database,
  Plus,
  Save,
  Trash2,
  Loader2,
  X,
  GripVertical,
  Printer,
  Eye,
  Pencil,
  PencilLine,
  Settings2,
} from "lucide-react";
import { DataWarnings } from "@/components/data-warnings";
import { ExportButtons } from "@/components/export-buttons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ChartViz } from "@/lib/ontology/schema";
import { VIZ_ITEMS, VIZ_LABEL_MAP, VizPicker, VizThumb } from "@/components/chart-parts";
import { KvChartView } from "@/components/charts";
import { EntryForm, type FormConfig } from "@/components/entry-form";
import { toEditorTiles, toDefTiles, type EditorTile, type EditorViz } from "@/lib/dashboard/editor";
import { FormEditor, type DatasetMeta } from "@/components/form-editor";
import {
  FieldSettings,
  FieldWidget,
  RecordPanel,
  fieldDefaultWidth,
  fieldPaletteGroups,
  useEntrySession,
  type ColumnInfo,
} from "@/components/field-widget";
import { EntrySetup } from "@/components/entry-setup";
import { FIELD_INFO, bindsAttribute, fieldInfo } from "@/lib/dashboard/fields";
import type { FieldKind } from "@/lib/ontology/schema";
import type { DashboardTile, TileFilter as TileFilterDef } from "@/lib/ontology/schema";

type Attr = { name: string; label: string; type?: string; options?: string[]; required?: boolean };
type ObjType = { type: string; label: string; titleAttribute?: string; attributes: Attr[] };
type Viz = EditorViz;
/** 登録アプリの入力先（/api/dashboard が返す）。 */
type EntryInfo = {
  dataset: string;
  datasetName: string;
  key: { mode: "auto"; prefix: string } | { mode: "column" };
  keyColumn: string;
  columns: ColumnInfo[];
  target: string | null;
  attributeOf: Record<string, string>;
};
type MeasureFn = "count" | "sum" | "avg" | "min" | "max";
type FilterOp = TileFilterDef["op"];
type TileFilter = TileFilterDef;
/**
 * 編集中のウィジェット＝定義そのもの（lib/dashboard/editor.ts）。
 * 項目を書き写す形にすると、定義に項目が増えたときに保存で黙って消える。
 */
type Widget = EditorTile;

const MEASURE_FNS: { fn: MeasureFn; label: string }[] = [
  { fn: "count", label: "件数" }, { fn: "sum", label: "合計" }, { fn: "avg", label: "平均" },
  { fn: "min", label: "最小" }, { fn: "max", label: "最大" },
];
const FILTER_OPS: { op: FilterOp; label: string }[] = [
  { op: "eq", label: "＝" }, { op: "ne", label: "≠" }, { op: "contains", label: "含む" },
  { op: "gt", label: "＞" }, { op: "gte", label: "≧" },
  { op: "lt", label: "＜" }, { op: "lte", label: "≦" },
];

/** 絞り込み条件を1件だけ差し替える（配列を壊さずに更新）。 */
const patchAt = (list: TileFilter[] | undefined, i: number, patch: Partial<TileFilter>): TileFilter[] =>
  (list ?? []).map((f, j) => (j === i ? { ...f, ...patch } : f));
type ResolvedParam = { name: string; label: string; value: string; options: string[] };
type Computed = {
  value?: number;
  data?: { key: string; count: number }[];
  cols?: { name: string; label: string; type?: string }[];
  rows?: Record<string, unknown>[];
  objectLabel?: string;
  attrLabel?: string;
  measureLabel?: string;
  total?: number;
  formOptions?: Record<string, { value: string; label: string }[]>;
  formOptionErrors?: Record<string, string>;
  nextGroupNo?: string;
};

const WIDGET_TYPES: { viz: Viz; label: string; icon?: ChartViz }[] = [
  { viz: "table", label: "テーブル" },
  ...VIZ_ITEMS.map((v) => ({ viz: v.viz as Viz, label: v.label, icon: v.viz })),
];

function isChartViz(v: Viz): v is ChartViz {
  return v !== "table" && v !== "form";
}

/** パレットの項目をドラッグで運ぶときの印（ウィジェットの種類と区別する）。 */
const FIELD_PREFIX = "field:";

let seq = 0;
const newId = () => `w${Date.now().toString(36)}${seq++}`;
const newAppId = () => `app_${Date.now().toString(36)}`;

export function WorkshopView() {
  const [title, setTitle] = useState("業務アプリ");
  const [appId, setAppId] = useState("");
  const [apps, setApps] = useState<{ id: string; title: string; group?: string }[]>([]);
  const [objects, setObjects] = useState<ObjType[]>([]);
  /** 明細入力の書き込み先を選ぶために、データセットの一覧と列が要る。 */
  const [datasets, setDatasets] = useState<DatasetMeta[]>([]);
  const [widgets, setWidgets] = useState<Widget[]>([]);
  const [computed, setComputed] = useState<Record<string, Computed>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [params, setParams] = useState<ResolvedParam[]>([]);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  /**
   * 既定は閲覧モード。記帳中にウィジェット設定を触って集計条件を壊すと、
   * 気づかないまま数字だけが変わるため、編集は明示的に切り替えて入る。
   * 認証が無いので「事故を防ぐ」ためのもので、権限による制限ではない。
   */
  const [editing, setEditing] = useState(false);
  /** 用途（参照＝見る／登録＝書く）。作るときに決まり、あとから変えない。 */
  const [purpose, setPurpose] = useState<"view" | "entry">("view");
  const [entry, setEntry] = useState<EntryInfo | null>(null);
  /** 作りかけの新しいアプリ（用途と登録先を決めるまで、部品は置けない） */
  const [pending, setPending] = useState(false);

  /** 取得した業務アプリをエディタに載せる。 */
  function applyApp(dash: Record<string, unknown>) {
    setApps((dash.apps as { id: string; title: string; group?: string }[]) ?? []);
    const ps = (dash.params as ResolvedParam[]) ?? [];
    setParams(ps);
    setParamValues(Object.fromEntries(ps.map((p) => [p.name, p.value])));
    setAppId((dash.id as string) ?? "");
    setTitle((dash.title as string) || "業務アプリ");
    setPurpose((dash.purpose as "view" | "entry") ?? "view");
    setEntry((dash.entry as EntryInfo | null) ?? null);
    setPending(false);
    setSelected(null);
    const tiles = (dash.tiles as Record<string, unknown>[]) ?? [];
    // 編集するのは定義そのもの（def）。tiles はパラメータ適用後の計算結果で、
    // それを保存し直すと "$year" が選択中の値に焼き付いて参照が壊れる。
    setWidgets(toEditorTiles((dash.def as DashboardTile[]) ?? []));
    const c: Record<string, Computed> = {};
    for (const t of tiles) c[t.id as string] = t as Computed;
    setComputed(c);
    syncUrl((dash.id as string) ?? "", editing);
  }

  /** URL にアプリと編集モードを残す（ブックマーク・共有できるようにする）。 */
  function syncUrl(id: string, edit: boolean) {
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search);
    if (id) q.set("id", id); else q.delete("id");
    if (edit) q.set("edit", "1"); else q.delete("edit");
    // 「新しいアプリを作成」で来た印は、読み込んだら外す（再読込のたびに空のアプリを足さない）
    q.delete("new");
    const qs = q.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }

  /** 業務アプリを1つ読み込む（タブ切替・パラメータ変更・削除後の再読込）。 */
  function loadApp(id?: string, values?: Record<string, string>) {
    const q = new URLSearchParams();
    if (id) q.set("id", id);
    for (const [k, v] of Object.entries(values ?? {})) q.set(`p_${k}`, v);
    const qs = q.toString();
    return fetch(`/api/dashboard${qs ? `?${qs}` : ""}`)
      .then((r) => r.json())
      .then(applyApp);
  }

  /** 実行時パラメータ（年度など）を変えて再計算する。 */
  function setParam(name: string, value: string) {
    const next = { ...paramValues, [name]: value };
    setParamValues(next);
    loadApp(appId, next);
  }

  /** 新しい業務アプリを作る（空のアプリを1つ足して切り替える）。 */
  function newApp() {
    const id = newAppId();
    setApps((a) => [...a, { id, title: "新しい業務アプリ" }]);
    setAppId(id);
    setTitle("新しい業務アプリ");
    setPurpose("view");
    setEntry(null);
    setPending(true);
    setWidgets([]);
    setComputed({});
    setSelected(null);
    setSavedAt("");
  }

  useEffect(() => {
    // URL で開くアプリとモードを指定できる（毎日使う画面をブックマークできる）
    const q = new URLSearchParams(window.location.search);
    const id = q.get("id");
    const creating = q.get("new") === "1";
    const edit = q.get("edit") === "1" || creating;
    Promise.all([

      fetch(`/api/dashboard${id ? `?id=${encodeURIComponent(id)}` : ""}`).then((r) => r.json()),
      fetch("/api/registry").then((r) => r.json()),
      fetch("/api/datasets").then((r) => r.json()),
    ]).then(([dash, reg, ds]) => {
      setObjects(reg.objects ?? []);
      setDatasets((ds.datasets ?? ds ?? []) as DatasetMeta[]);
      setEditing(edit);
      applyApp(dash);
      // 一覧の「新しいアプリを作成」から来たら、空のアプリを編集モードで用意する（保存するまで定義は増えない）
      if (creating) {
        newApp();
        syncUrl("", true);
      }
    });
    // 初期表示のみ。以後の切替は loadApp から行う
  }, []);

  async function removeApp() {
    if (!appId) return;
    await fetch(`/api/defs/dashboard?id=${encodeURIComponent(appId)}`, { method: "DELETE" });
    await loadApp();
  }

  async function refresh(w: Widget) {
    try {
      const apiViz = w.viz === "kpi" ? "stat" : w.viz;
      const res = await fetch("/api/dashboard/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...w, viz: apiViz }),
      });
      if (res.ok) {
        const data = await res.json();
        setComputed((c) => ({ ...c, [w.id]: data }));
      }
    } catch {
      /* プレビュー失敗は無視（設定途中） */
    }
  }

  function addWidget(viz: Viz, insertAt?: number) {
    const obj = objects[0];
    if (!obj) {
      setError("先にオントロジー型を作成してください（左のデータソースが空です）");
      return;
    }
    const needsGroup = isChartViz(viz) && viz !== "kpi";
    const w: Widget = {
      id: newId(),
      title: viz === "table" ? "テーブル" : viz === "form" ? "明細入力" : VIZ_LABEL_MAP[viz as ChartViz] ?? viz,
      viz,
      object: obj.type,
      groupBy: needsGroup ? obj.attributes[0]?.name : undefined,
      columns: viz === "table" ? obj.attributes.slice(0, 5).map((a) => a.name) : [],
      width: viz === "table" || viz === "form" ? "full" : "half",
      filter: [],
      filterMatch: "all",
      sort: [],
    };
    setWidgets((ws) => {
      if (insertAt != null && insertAt >= 0 && insertAt <= ws.length) {
        const next = [...ws];
        next.splice(insertAt, 0, w);
        return next;
      }
      return [...ws, w];
    });
    setSelected(w.id);
    setError("");
    refresh(w);
  }

  /** 入力項目（部品パレットの「データ更新」）を足す。値を持つ項目は、既定で新しい項目として作る指定。 */
  function addField(kind: FieldKind, insertAt?: number) {
    // 入力項目は登録アプリにだけ置ける（書き込み先＝入力先が、アプリの定義にあるのは登録アプリだけ）
    if (purpose !== "entry" || !entry) {
      setError("入力項目は登録アプリにだけ置けます（このアプリは参照アプリです）");
      return;
    }
    const info = fieldInfo(kind);
    const w: Widget = {
      id: newId(),
      title: info.label,
      viz: "field",
      object: entry.target ?? "",
      columns: [],
      width: fieldDefaultWidth(kind),
      filter: [],
      filterMatch: "all",
      sort: [],
      field: {
        kind,
        options: info.choice ? ["選択肢1", "選択肢2"] : [],
        required: false,
        create: info.binds,
        ...(kind === "calc" ? { calc: { left: "0", op: "+" as const, right: "1" } } : {}),
      },
    };
    setWidgets((ws) => {
      if (insertAt != null && insertAt >= 0 && insertAt <= ws.length) {
        const next = [...ws];
        next.splice(insertAt, 0, w);
        return next;
      }
      return [...ws, w];
    });
    setSelected(w.id);
    setError("");
  }

  /** パレットからの追加（クリック・ドラッグ共通）。"field:<種類>" は入力項目。 */
  function addFromPalette(key: string, insertAt?: number) {
    if (key.startsWith(FIELD_PREFIX)) addField(key.slice(FIELD_PREFIX.length) as FieldKind, insertAt);
    else addWidget(key as Viz, insertAt);
  }

  function addTableFor(type: string) {
    const obj = objects.find((o) => o.type === type);
    if (!obj) return;
    const w: Widget = {
      id: newId(),
      title: `${obj.label}テーブル`,
      viz: "table",
      object: type,
      columns: obj.attributes.slice(0, 5).map((a) => a.name),
      width: "full",
      filter: [],
      filterMatch: "all",
      sort: [],
    };
    setWidgets((ws) => [...ws, w]);
    setSelected(w.id);
    refresh(w);
  }

  function update(id: string, patch: Partial<Widget>, recompute = true) {
    setWidgets((ws) => {
      const next = ws.map((w) => (w.id === id ? { ...w, ...patch } : w));
      if (recompute) {
        const w = next.find((x) => x.id === id);
        if (w) refresh(w);
      }
      return next;
    });
  }

  function remove(id: string) {
    setWidgets((ws) => ws.filter((w) => w.id !== id));
    if (selected === id) setSelected(null);
  }

  function moveWidget(fromIdx: number, toIdx: number) {
    setWidgets((ws) => {
      const next = [...ws];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx > fromIdx ? toIdx - 1 : toIdx, 0, moved);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const tiles = toDefTiles(widgets);
      const id = appId || "main";
      const res = await fetch("/api/defs/dashboard", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, title, tiles }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "保存に失敗しました");
        return;
      }
      setAppId(id);
      setApps((a) => (a.some((x) => x.id === id) ? a.map((x) => (x.id === id ? { ...x, title } : x)) : [...a, { id, title }]));
      setSavedAt(new Date().toLocaleTimeString("ja-JP"));
      // 「新しい項目として作る」項目は、保存で入力先に列が足され、項目はそれに結びつく。
      // 画面の側も、足された列と結びつけ済みの項目に読み直す（でないと、まだ作られていない扱いのまま）
      if (data.added > 0) {
        const reg = await fetch("/api/registry").then((r) => r.json());
        setObjects(reg.objects ?? []);
        await loadApp(id);
      }
    } finally {
      setSaving(false);
    }
  }

  const sel = widgets.find((w) => w.id === selected) ?? null;

  /**
   * 入力項目の記録（アプリで 1 つ）。保存したら、閲覧中は数字・表を引き直す。
   * 編集中は引き直さない（保存前のウィジェット編集を巻き戻さないため）。
   */
  const records = useEntrySession(appId, () => {
    if (!editing) loadApp(appId);
  });
  const selectRecord = records.select;
  useEffect(() => {
    // 別のアプリに移ったら、開いていた記録は閉じる
    selectRecord(null);
  }, [appId, selectRecord]);
  const hasFields = widgets.some((w) => w.viz === "field" && w.field && fieldInfo(w.field.kind).group !== "layout");
  const columnOf = (w: Widget): ColumnInfo | undefined =>
    w.field?.column ? entry?.columns.find((c) => c.name === w.field?.column) : undefined;

  function saveRecord() {
    const mine = widgets.filter((w) => w.viz === "field" && w.field);
    if (mine.some((w) => w.field?.create))
      return setError("まだ追加されていない項目があります。先に「保存」でアプリを保存してください");
    records.save(
      mine
        .filter((w) => w.field?.required && bindsAttribute(w.field.kind) && w.field.column)
        .map((w) => ({ column: w.field!.column! })),
    );
  }

  function handleDragOverPreview(e: React.DragEvent, idx: number) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropTarget(idx);
  }

  function handleDropOnPreview(e: React.DragEvent, idx: number) {
    e.preventDefault();
    setDropTarget(null);
    const newViz = e.dataTransfer.getData("application/widget-new");
    if (newViz) {
      addFromPalette(newViz, idx);
      return;
    }
    if (dragId) {
      const fromIdx = widgets.findIndex((w) => w.id === dragId);
      if (fromIdx >= 0 && fromIdx !== idx) moveWidget(fromIdx, idx);
      setDragId(null);
    }
  }

  function handleDropOnEnd(e: React.DragEvent) {
    e.preventDefault();
    setDropTarget(null);
    const newViz = e.dataTransfer.getData("application/widget-new");
    if (newViz) {
      addFromPalette(newViz);
      return;
    }
    if (dragId) {
      const fromIdx = widgets.findIndex((w) => w.id === dragId);
      if (fromIdx >= 0) moveWidget(fromIdx, widgets.length);
      setDragId(null);
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4.5rem)]">
      {/* 業務アプリのタブ: 1アプリ＝defs/dashboards/<id>.json
          出すのは **同じ束ねの中だけ**。全アプリを並べると増えるほど横に伸びて
          一度に 3〜4 本しか見えなくなる（束ねをまたぐ切替は「アプリの一覧」から） */}
      <div className="flex items-center gap-1 border-b pb-1 mb-3 overflow-x-auto">
        {apps
          .filter((a) => {
            // 束ねが宣言されていればその中だけ。宣言が無いものは
            // 「その画面 1 つで 1 アプリ」なので、自分だけを出す
            const g = apps.find((x) => x.id === appId)?.group ?? "";
            return g ? (a.group ?? "") === g : a.id === appId;
          })
          .map((a) => (
          <button
            key={a.id}
            onClick={() => loadApp(a.id)}
            className={
              "shrink-0 rounded-t-md px-3 py-1.5 text-sm " +
              (a.id === appId ? "border-b-2 border-primary font-medium" : "text-muted-foreground hover:text-foreground")
            }
          >
            {a.title}
          </button>
        ))}
        <button
          onClick={newApp}
          className="shrink-0 inline-flex items-center gap-1 px-2 py-1.5 text-sm text-primary hover:bg-accent rounded-md"
        >
          <Plus className="size-3.5" /> 新しいアプリ
        </button>
      </div>

      {/* 確定済みの数字が古い＝この画面の集計が信用できない状態。記帳する人の目に入る場所に出す */}
      <div className="pb-2 empty:pb-0">
        <DataWarnings />
      </div>

      {params.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 pb-2">
          {params.map((p) => (
            <label key={p.name} className="inline-flex items-center gap-1.5 text-sm">
              <span className="text-xs text-muted-foreground">{p.label}</span>
              <select
                value={paramValues[p.name] ?? p.value}
                onChange={(e) => setParam(p.name, e.target.value)}
                className="h-8 rounded-md border bg-background px-2 text-sm"
              >
                {p.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 pb-3">
        {editing ? (
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-9 max-w-xs font-medium"
          />
        ) : (
          <h2 className="text-base font-medium">{title}</h2>
        )}
        <div className="ml-auto flex items-center gap-2">
          {savedAt && <span className="text-xs text-muted-foreground">保存: {savedAt}</span>}
          {error && <span className="text-xs text-destructive">{error}</span>}
          {appId && apps.some((a) => a.id === appId) && (
            <>
              <a
                href={`/dashboard/print?${new URLSearchParams({ id: appId, ...Object.fromEntries(Object.entries(paramValues).map(([k, v]) => [`p_${k}`, v])) })}`}
                className="inline-flex items-center gap-1 rounded-md border px-2 h-8 text-sm hover:bg-accent"
                title="帳票として印刷 / PDF 保存"
              >
                <Printer className="size-4" /> 帳票
              </a>
              <ExportButtons
                target={{ dashboard: appId, params: paramValues }}
                className="rounded-md border px-1.5 h-8"
              />
              {editing && (
                <Button size="sm" variant="ghost" onClick={removeApp} title="このアプリを削除">
                  <Trash2 className="size-4" />
                </Button>
              )}
            </>
          )}
          {editing ? (
            <>
              <Button size="sm" onClick={save} disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                保存
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => { setEditing(false); setSelected(null); syncUrl(appId, false); }}
                title="ウィジェットの設定を触れない状態に戻します"
              >
                <Eye className="size-4" /> 閲覧に戻る
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => { setEditing(true); syncUrl(appId, true); }}
              title="ウィジェットの追加・設定・削除ができるようになります"
            >
              <Pencil className="size-4" /> 編集
            </Button>
          )}
        </div>
      </div>

      <div className={"flex-1 grid gap-3 min-h-0 " + (editing ? "grid-cols-[220px_1fr_260px]" : "grid-cols-1")}>
        {/* 左: データ参照（ウィジェット・データソース）／データ更新（項目）（編集時のみ） */}
        <div className={"rounded-lg border overflow-auto p-3 space-y-4 " + (editing ? "" : "hidden")}>
          {/*
            データを見る部品（ウィジェットとデータソース）と、データを書き換える部品（項目）は別の見出し。
            **用途に合うほうだけ開く**（参照アプリは「データ参照」、登録アプリは「データ更新」）。
            もう一方は畳んで、全部で何種類あるかだけ出す（開けば使える）。
          */}
          <details key={`ref-${purpose}`} open={purpose === "view"} className="group space-y-3">
            <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground">
              データ参照
              <span className="ml-1 font-normal group-open:hidden">（全 {WIDGET_TYPES.length + 1} 種）</span>
            </summary>
            <div className="mt-3 space-y-3">
            <WidgetAddPicker onAdd={addFromPalette} />
            {/*
              **型を全部ボタンで並べない。** 型が増えるほど、この脇の列だけが
              縦に伸びる（50 個あれば 50 個ぶん）。選んだら足す形にする。
            */}
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Database className="size-4 shrink-0 text-muted-foreground" />
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) addTableFor(e.target.value);
                  }}
                  className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
                >
                  <option value="">型を選んで表を足す…</option>
                  {objects.map((o) => (
                    <option key={o.type} value={o.type}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {objects.length === 0
                  ? "型がありません。オントロジーで作成してください。"
                  : `全 ${objects.length} 件`}
              </p>
            </div>
            </div>
          </details>
          <details key={`ent-${purpose}`} open={purpose === "entry"} className="group space-y-1.5 border-t pt-4">
            <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground">
              データ更新
              <span className="ml-1 font-normal group-open:hidden">（全 {FIELD_INFO.length} 種）</span>
            </summary>
            <div className="mt-1.5">
              {purpose === "entry" ? (
                <FieldPalette onAdd={addFromPalette} />
              ) : (
                <p className="text-[11px] text-muted-foreground">入力項目は登録アプリにだけ置けます。</p>
              )}
            </div>
          </details>
        </div>

        {/* 中央: プレビュー（ドラッグ&ドロップ対応） */}
        <div
          className={"overflow-auto " + (editing ? "rounded-lg border bg-muted/30 p-4" : "p-1")}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (widgets.length === 0) setDropTarget(0); }}
          onDragLeave={() => setDropTarget(null)}
          onDrop={widgets.length === 0 ? (e) => handleDropOnEnd(e) : undefined}
        >
          {pending && editing ? (
            <EntrySetup
              appId={appId}
              datasets={datasets}
              onView={() => setPending(false)}
              onCreated={async (id) => {
                // 作った定義とデータセットを読み直して、編集のまま開く
                const [reg, ds] = await Promise.all([
                  fetch("/api/registry").then((r) => r.json()),
                  fetch("/api/datasets").then((r) => r.json()),
                ]);
                setObjects(reg.objects ?? []);
                setDatasets((ds.datasets ?? ds ?? []) as DatasetMeta[]);
                await loadApp(id);
              }}
            />
          ) : widgets.length === 0 && purpose !== "entry" ? (
            <div className={"h-full flex items-center justify-center text-center text-sm text-muted-foreground rounded-lg border-2 border-dashed transition-colors " + (dropTarget != null ? "border-primary bg-primary/5" : "border-transparent")}>
              {editing ? "ウィジェットを追加、またはここにドラッグ&ドロップしてください。" : "このアプリにはまだウィジェットがありません。「編集」から追加できます。"}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {purpose === "entry" && entry && (hasFields || !editing) && (
                <div className="col-span-2">
                  <RecordPanel
                    type={entry.target}
                    columns={entry.columns}
                    attributeOf={entry.attributeOf}
                    session={records.session}
                    onSelect={records.select}
                    onSave={saveRecord}
                  />
                </div>
              )}
              {widgets.map((w, i) => (
                <div
                  key={w.id}
                  className={w.width === "full" ? "col-span-2" : ""}
                >
                  {dropTarget === i && (
                    <div className="h-1 rounded bg-primary mb-2 transition-all" />
                  )}
                  <div
                    draggable={editing}
                    onDragStart={(e) => {
                      setDragId(w.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => { setDragId(null); setDropTarget(null); }}
                    onDragOver={(e) => handleDragOverPreview(e, i)}
                    onDrop={(e) => handleDropOnPreview(e, i)}
                    onClick={editing ? () => setSelected(w.id) : undefined}
                    className={
                      "rounded-lg border bg-card p-3 cursor-grab active:cursor-grabbing transition-colors group " +
                      (dragId === w.id ? "opacity-40 " : "") +
                      (!editing ? "" : selected === w.id ? "ring-1 ring-primary border-primary" : "hover:border-primary/50")
                    }
                  >
                    <div className="flex items-start gap-1">
                      <GripVertical className="size-4 mt-0.5 shrink-0 text-muted-foreground/40 group-hover:text-muted-foreground" />
                      <div className="flex-1 min-w-0">
                        {w.viz === "field" && w.field ? (
                          <FieldWidget
                            title={w.title}
                            field={w.field}
                            column={columnOf(w)}
                            session={records.session}
                            onChange={(v) => { const c = columnOf(w); if (c) records.setValue(c.name, v); }}
                          />
                        ) : (
                        <WidgetPreview
                          title={w.title}
                          viz={w.viz}
                          c={computed[w.id]}
                          form={w.form}
                          onSaved={() => loadApp(appId)}
                        />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              {/* 末尾ドロップゾーン */}
              <div
                className={"col-span-2 transition-all " + (dropTarget === widgets.length ? "h-8 rounded-lg border-2 border-dashed border-primary bg-primary/5" : "h-2")}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDropTarget(widgets.length); }}
                onDrop={handleDropOnEnd}
              />
            </div>
          )}
        </div>

        {/* 右: 設定（編集時のみ） */}
        <div className={"rounded-lg border overflow-auto p-3 " + (editing ? "" : "hidden")}>
          {!sel ? (
            <p className="text-sm text-muted-foreground">ウィジェットを選択すると設定を編集できます。</p>
          ) : (
            <WidgetSettings
              key={sel.id}
              widget={sel}
              objects={objects}
              datasets={datasets}
              entry={entry}
              onChange={(patch, recompute) => update(sel.id, patch, recompute)}
              onRemove={() => remove(sel.id)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- 項目パレット（左の列） ---------- */

/**
 * 入力項目の一覧。画面に置いた項目の値を、オントロジーの記録として書き込める。
 * クリックで末尾に足し、ドラッグで好きな位置に置く。
 */
function FieldPalette({ onAdd }: { onAdd: (key: string) => void }) {
  return (
    <div className="space-y-2">
      {fieldPaletteGroups().map((g) => (
        <div key={g.group}>
          {g.label && <div className="mb-1 text-[11px] text-muted-foreground">{g.label}</div>}
          <div className="grid grid-cols-2 gap-1">
            {g.items.map((i) => (
              <button
                key={i.kind}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/widget-new", FIELD_PREFIX + i.kind);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onAdd(FIELD_PREFIX + i.kind)}
                className="min-w-0 truncate rounded border bg-background px-1.5 py-1.5 text-left text-xs hover:bg-accent cursor-grab"
                title={i.label}
              >
                {i.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- ウィジェット追加ドロップダウン ---------- */

function WidgetAddPicker({ onAdd }: { onAdd: (viz: Viz) => void }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const reposition = useCallback(() => {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: r.left });
  }, []);

  useEffect(() => {
    if (!open) return;
    reposition();
    const close = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open, reposition]);

  function startDrag(e: React.DragEvent, viz: Viz) {
    e.dataTransfer.setData("application/widget-new", viz);
    e.dataTransfer.effectAllowed = "copy";
    setOpen(false);
  }

  return (
    <>
      <Button
        ref={btnRef}
        variant="outline"
        size="sm"
        className="w-full justify-start gap-2"
        onClick={() => setOpen((v) => !v)}
      >
        <Plus className="size-4" />
        ウィジェットを追加
      </Button>
      {open && (
        <div
          ref={menuRef}
          className="fixed z-50 rounded-md border bg-popover shadow-lg p-1 w-56 max-h-80 overflow-auto"
          style={{ top: pos.top, left: pos.left }}
        >
          <button
            draggable
            onDragStart={(e) => startDrag(e, "table")}
            onClick={() => { onAdd("table"); setOpen(false); }}
            className="flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-accent text-left cursor-grab"
          >
            <TableIcon className="size-5 shrink-0 text-muted-foreground" />
            テーブル
          </button>
          {/* データを「見る」だけでなく「入れる」ウィジェットも、ここから作れる必要がある */}
          <button
            draggable
            onDragStart={(e) => startDrag(e, "form")}
            onClick={() => { onAdd("form"); setOpen(false); }}
            className="flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-accent text-left cursor-grab"
          >
            <PencilLine className="size-5 shrink-0 text-muted-foreground" />
            明細入力
          </button>
          {VIZ_ITEMS.map(({ viz, label }) => (
            <button
              key={viz}
              draggable
              onDragStart={(e) => startDrag(e, viz)}
              onClick={() => { onAdd(viz); setOpen(false); }}
              className="flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-accent text-left cursor-grab"
            >
              <VizThumb viz={viz} size={22} />
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------- ウィジェットプレビュー ---------- */

/** 表のセル表示。数値は桁区切り（会計の金額列がそのままでは読めないため）。 */
function cell(value: unknown, type?: string): string {
  if (value === undefined || value === null || value === "") return "";
  if (type === "number") {
    const n = Number(value);
    if (Number.isFinite(n)) return n.toLocaleString();
  }
  return String(value);
}

function WidgetPreview({
  title,
  viz,
  c,
  form,
  onSaved,
}: {
  title: string;
  viz: Viz;
  c?: Computed;
  form?: FormConfig;
  onSaved?: () => void;
}) {
  const kvData = (c?.data ?? []).map((d) => ({ key: d.key, value: d.count }));

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {!c ? (
        <div className="text-xs text-muted-foreground">計算中…</div>
      ) : viz === "form" ? (
        form ? (
          <EntryForm config={form} options={c.formOptions} optionErrors={c.formOptionErrors} nextGroupNo={c.nextGroupNo} onSaved={onSaved} />
        ) : (
          <div className="text-xs text-muted-foreground">
            右の「入力項目」から、書き込み先と入力欄を決めてください。
          </div>
        )
      ) : viz === "kpi" ? (
        <div>
          <div className="text-3xl font-semibold tabular-nums">{(c.value ?? 0).toLocaleString()}</div>
          {c.measureLabel && c.measureLabel !== "件数" && (
            <div className="text-[10px] text-muted-foreground">{c.measureLabel}</div>
          )}
        </div>
      ) : viz === "table" ? (
        <div className="rounded border overflow-x-auto max-h-56">
          <Table>
            <TableHeader>
              <TableRow>
                {(c.cols ?? []).map((col) => (
                  <TableHead key={col.name} className="text-[11px] whitespace-nowrap">{col.label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(c.rows ?? []).slice(0, 8).map((r, i) => (
                <TableRow key={i}>
                  {(c.cols ?? []).map((col) => (
                    <TableCell
                      key={col.name}
                      className={"text-[11px] whitespace-nowrap " + (col.type === "number" ? "text-right tabular-nums" : "")}
                    >
                      {cell(r[col.name], col.type)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : kvData.length === 0 ? (
        <div className="text-xs text-muted-foreground">集計結果がありません。</div>
      ) : (
        <KvChartView data={kvData} viz={viz as ChartViz} />
      )}
    </div>
  );
}

/* ---------- ウィジェット設定 ---------- */

function WidgetSettings({
  widget,
  objects,
  datasets,
  entry,
  onChange,
  onRemove,
}: {
  widget: Widget;
  objects: ObjType[];
  datasets: DatasetMeta[];
  entry: EntryInfo | null;
  onChange: (patch: Partial<Widget>, recompute?: boolean) => void;
  onRemove: () => void;
}) {
  const obj = objects.find((o) => o.type === widget.object);
  const attrs = obj?.attributes ?? [];
  const numericAttrs = attrs.filter((a) => a.type === "number");
  const needsGroupBy = isChartViz(widget.viz) && widget.viz !== "kpi" && widget.viz !== "scatter";
  const [editingForm, setEditingForm] = useState(false);

  if (widget.viz === "field" && widget.field) {
    const field = widget.field;
    return (
      <div className="space-y-3 text-sm">
        <div className="flex items-center justify-between">
          <span className="font-medium">項目の設定</span>
          <button onClick={onRemove} className="text-muted-foreground hover:text-destructive" title="削除">
            <Trash2 className="size-4" />
          </button>
        </div>
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">
            {fieldInfo(field.kind).binds ? "項目名（タイトル）" : "表示する文言（タイトル）"}
          </span>
          <Input value={widget.title} onChange={(e) => onChange({ title: e.target.value }, false)} className="h-8 text-sm" />
        </label>
        <p className="text-xs text-muted-foreground">
          入力先: {entry?.datasetName ?? "（なし）"}
        </p>
        <FieldSettings
          title={widget.title}
          field={field}
          columns={entry?.columns ?? []}
          keyColumn={entry?.keyColumn ?? ""}
          keyAuto={entry?.key.mode === "auto"}
          onChange={(next) => onChange({ field: next }, false)}
        />
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">幅</span>
          <select value={widget.width} onChange={(e) => onChange({ width: e.target.value as "half" | "full" }, false)} className="h-8 rounded-md border bg-background px-2 text-sm">
            <option value="half">半分</option>
            <option value="full">全幅</option>
          </select>
        </label>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-medium">ウィジェット設定</span>
        <button onClick={onRemove} className="text-muted-foreground hover:text-destructive" title="削除">
          <Trash2 className="size-4" />
        </button>
      </div>

      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">タイトル</span>
        <Input value={widget.title} onChange={(e) => onChange({ title: e.target.value }, false)} className="h-8 text-sm" />
      </label>

      <div className="grid gap-1">
        <span className="text-xs text-muted-foreground">種類</span>
        {widget.viz === "table" || widget.viz === "form" ? (
          <div className="flex items-center gap-2 h-8 rounded-md border bg-background px-2 text-sm">
            <TableIcon className="size-4 text-muted-foreground" />
            {widget.viz === "form" ? "明細入力" : "テーブル"}
          </div>
        ) : (
          <VizPicker
            value={widget.viz as ChartViz}
            onChange={(v) => {
              const needsGroup = v !== "kpi" && v !== "scatter";
              onChange({
                viz: v,
                groupBy: needsGroup ? (widget.groupBy || attrs[0]?.name) : undefined,
              });
            }}
          />
        )}
      </div>

      {widget.viz === "form" && (
        <div className="grid gap-1">
          <span className="text-xs text-muted-foreground">入力項目</span>
          <Button size="sm" variant="outline" className="h-8 justify-start text-xs" onClick={() => setEditingForm(true)}>
            <Settings2 className="size-3.5" />
            {widget.form
              ? `${datasets.find((d) => d.id === widget.form!.dataset)?.name ?? widget.form.dataset} へ書き込む（${widget.form.header.length + widget.form.lines.length}項目）`
              : "書き込み先と入力項目を決める"}
          </Button>
          {editingForm && (
            <FormEditor
              value={widget.form}
              datasets={datasets}
              onSave={(form) => { onChange({ form }); setEditingForm(false); }}
              onClose={() => setEditingForm(false)}
            />
          )}
        </div>
      )}

      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">データソース（型）</span>
        <select
          value={widget.object}
          onChange={(e) => {
            const o = objects.find((x) => x.type === e.target.value);
            onChange({
              object: e.target.value,
              groupBy: needsGroupBy ? o?.attributes[0]?.name : undefined,
              columns: widget.viz === "table" ? (o?.attributes ?? []).slice(0, 5).map((a) => a.name) : [],
            });
          }}
          className="h-8 rounded-md border bg-background px-2 text-sm"
        >
          {objects.map((o) => <option key={o.type} value={o.type}>{o.label}</option>)}
        </select>
      </label>

      {needsGroupBy && (
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">グループ化する属性</span>
          <select value={widget.groupBy ?? ""} onChange={(e) => onChange({ groupBy: e.target.value })} className="h-8 rounded-md border bg-background px-2 text-sm">
            {attrs.map((a) => <option key={a.name} value={a.name}>{a.label}</option>)}
          </select>
        </label>
      )}

      {/* 集計: 件数だけでなく金額の合計・平均も出せる */}
      {widget.viz !== "table" && (
        <div className="grid gap-1">
          <span className="text-xs text-muted-foreground">集計</span>
          <div className="flex gap-1">
            <select
              value={widget.measure?.fn ?? "count"}
              onChange={(e) => {
                const fn = e.target.value as MeasureFn;
                onChange({ measure: fn === "count" ? { fn } : { fn, attribute: widget.measure?.attribute || numericAttrs[0]?.name } });
              }}
              className="h-8 flex-1 rounded-md border bg-background px-2 text-sm"
            >
              {MEASURE_FNS.map((m) => <option key={m.fn} value={m.fn}>{m.label}</option>)}
            </select>
            {(widget.measure?.fn ?? "count") !== "count" && (
              <select
                value={widget.measure?.attribute ?? ""}
                onChange={(e) => onChange({ measure: { fn: widget.measure?.fn ?? "sum", attribute: e.target.value } })}
                className="h-8 flex-1 rounded-md border bg-background px-2 text-sm"
              >
                {(numericAttrs.length ? numericAttrs : attrs).map((a) => <option key={a.name} value={a.name}>{a.label}</option>)}
              </select>
            )}
          </div>
        </div>
      )}

      {/* 絞り込み: 同じ型から B/S と P/L を切り出す等 */}
      <div className="grid gap-1">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">絞り込み</span>
          {(widget.filter ?? []).length > 1 && (
            <select
              value={widget.filterMatch ?? "all"}
              onChange={(e) => onChange({ filterMatch: e.target.value as "all" | "any" })}
              className="h-7 rounded-md border bg-background px-1 text-xs"
            >
              <option value="all">すべて（かつ）</option>
              <option value="any">いずれか（または）</option>
            </select>
          )}
        </div>
        {(widget.filter ?? []).map((f, i) => (
          <div key={i} className="flex gap-1">
            <select value={f.attribute} onChange={(e) => onChange({ filter: patchAt(widget.filter, i, { attribute: e.target.value }) })} className="h-8 flex-1 min-w-0 rounded-md border bg-background px-1 text-xs">
              {attrs.map((a) => <option key={a.name} value={a.name}>{a.label}</option>)}
            </select>
            <select value={f.op} onChange={(e) => onChange({ filter: patchAt(widget.filter, i, { op: e.target.value as FilterOp }) })} className="h-8 w-16 rounded-md border bg-background px-1 text-xs">
              {FILTER_OPS.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
            </select>
            {f.op === "empty" || f.op === "notEmpty" ? (
              <span className="h-8 w-20 self-center text-xs text-muted-foreground">値は不要</span>
            ) : (
              <Input value={f.value} onChange={(e) => onChange({ filter: patchAt(widget.filter, i, { value: e.target.value }) })} className="h-8 w-20 text-xs" />
            )}
            <button onClick={() => onChange({ filter: (widget.filter ?? []).filter((_, j) => j !== i) })} className="text-muted-foreground hover:text-destructive"><X className="size-3.5" /></button>
          </div>
        ))}
        <button
          onClick={() => onChange({ filter: [...(widget.filter ?? []), { attribute: attrs[0]?.name ?? "", op: "eq" as FilterOp, value: "" }] })}
          className="text-xs text-primary text-left hover:underline"
          disabled={!attrs.length}
        >
          ＋ 条件を追加
        </button>
      </div>

      {/* 並び替え: 先に書いたキーが優先（区分順、その中でコード順、のように重ねられる） */}
      <div className="grid gap-1">
        <span className="text-xs text-muted-foreground">
          並び替え{(widget.sort ?? []).length > 1 && "（上のキーが優先）"}
        </span>
        {(widget.sort ?? []).map((srt, i) => (
          <div key={i} className="flex gap-1">
            <select
              value={srt.attribute}
              onChange={(e) =>
                onChange({ sort: (widget.sort ?? []).map((x, j) => (j === i ? { ...x, attribute: e.target.value } : x)) })
              }
              className="h-8 flex-1 min-w-0 rounded-md border bg-background px-1 text-xs"
            >
              {widget.viz !== "table" && <option value="__value">集計値</option>}
              {attrs.map((a) => <option key={a.name} value={a.name}>{a.label}</option>)}
            </select>
            <select
              value={srt.order}
              onChange={(e) =>
                onChange({ sort: (widget.sort ?? []).map((x, j) => (j === i ? { ...x, order: e.target.value as "asc" | "desc" } : x)) })
              }
              className="h-8 w-20 rounded-md border bg-background px-1 text-xs"
            >
              <option value="asc">昇順</option>
              <option value="desc">降順</option>
            </select>
            <button onClick={() => onChange({ sort: (widget.sort ?? []).filter((_, j) => j !== i) })} className="text-muted-foreground hover:text-destructive"><X className="size-3.5" /></button>
          </div>
        ))}
        <button
          onClick={() => onChange({ sort: [...(widget.sort ?? []), { attribute: attrs[0]?.name ?? "", order: "asc" as const }] })}
          className="text-xs text-primary text-left hover:underline"
          disabled={!attrs.length}
        >
          ＋ 並び替えを追加
        </button>
      </div>

      {widget.viz === "table" && (
        <div className="grid gap-1">
          <span className="text-xs text-muted-foreground">表示する列</span>
          <div className="rounded border divide-y max-h-48 overflow-auto">
            {attrs.map((a) => {
              const on = widget.columns.includes(a.name);
              return (
                <label key={a.name} className="flex items-center gap-2 px-2 py-1 text-xs">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) =>
                      onChange({ columns: e.target.checked ? [...widget.columns, a.name] : widget.columns.filter((c) => c !== a.name) })
                    }
                  />
                  {a.label}
                </label>
              );
            })}
          </div>
        </div>
      )}

      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">幅</span>
        <select value={widget.width} onChange={(e) => onChange({ width: e.target.value as "half" | "full" }, false)} className="h-8 rounded-md border bg-background px-2 text-sm">
          <option value="half">半分</option>
          <option value="full">全幅</option>
        </select>
      </label>

      <Badge variant="secondary" className="text-[10px] gap-1 font-normal">
        <X className="size-2.5 opacity-0" />defs/dashboards に保存されます
      </Badge>
    </div>
  );
}
