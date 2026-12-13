"use client";

import { useState } from "react";
import { BarChart3, ClipboardEdit, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DatasetMeta } from "@/components/form-editor";

/**
 * 新しい業務アプリの作成（用途と、登録アプリの登録先を決める）。
 *
 * 用途は **作るときに選び、あとから変えない**（参照アプリは見るための画面、登録アプリは
 * データセットへ書く画面で、置ける部品・要る権限・壊れ方が違う）。
 * 登録先は、新しく作る／既存のデータセットを選ぶ。作る前に「何が作られるか」と注意を見せ、
 * 確認されてから作る（作ったものは定義とデータセットなので、取り消しには手間がかかる）。
 */

type Plan = { creates: string[]; warnings: string[]; datasetName: string; keyColumn: string };

export function EntrySetup({
  appId,
  datasets,
  onView,
  onCreated,
}: {
  appId: string;
  datasets: DatasetMeta[];
  /** 参照アプリにする（空のアプリのまま編集を続ける） */
  onView: () => void;
  /** 登録アプリを作り終えた */
  onCreated: (appId: string) => void;
}) {
  const [purpose, setPurpose] = useState<"" | "entry">("");
  const [title, setTitle] = useState("新しい登録アプリ");
  const [source, setSource] = useState<"new" | "existing">("new");
  const [keyLabel, setKeyLabel] = useState("受付番号");
  const [dataset, setDataset] = useState("");
  const [keyMode, setKeyMode] = useState<"auto" | "column">("auto");
  const [prefix, setPrefix] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const writable = datasets.filter((d) => d.pipelineId === undefined);

  const body = (action: "plan" | "apply") =>
    JSON.stringify({
      action,
      setup: {
        appId,
        title: title.trim(),
        source: source === "new" ? { mode: "new", keyLabel: keyLabel.trim() } : { mode: "existing", dataset },
        key: keyMode === "auto" ? { mode: "auto", prefix } : { mode: "column" },
      },
    });

  async function call(action: "plan" | "apply") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/dashboard/entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body(action),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "処理に失敗しました");
        return;
      }
      if (action === "plan") setPlan(data as Plan);
      else onCreated(appId);
    } finally {
      setBusy(false);
    }
  }

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPlan(null); // 設定を変えたら、確認し直す
  };

  if (purpose === "") {
    return (
      <div className="mx-auto max-w-2xl space-y-3 p-6">
        <h3 className="text-base font-medium">どんなアプリを作りますか</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            onClick={onView}
            className="space-y-1 rounded-lg border bg-card p-4 text-left hover:border-primary"
          >
            <div className="flex items-center gap-2 font-medium">
              <BarChart3 className="size-4" /> データを見る（参照）
            </div>
            <p className="text-xs text-muted-foreground">グラフ・表・数値でデータを見る画面を作ります。データは書き換えません。</p>
          </button>
          <button
            onClick={() => setPurpose("entry")}
            className="space-y-1 rounded-lg border bg-card p-4 text-left hover:border-primary"
          >
            <div className="flex items-center gap-2 font-medium">
              <ClipboardEdit className="size-4" /> データを登録する（登録）
            </div>
            <p className="text-xs text-muted-foreground">入力フォームを作り、データセットに記録を登録・訂正します。</p>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6 text-sm">
      <h3 className="text-base font-medium">登録アプリを作る</h3>

      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">アプリ名</span>
        <Input value={title} onChange={(e) => edit(setTitle)(e.target.value)} className="h-8" />
      </label>

      <fieldset className="space-y-2">
        <legend className="text-xs text-muted-foreground">登録先のデータセット</legend>
        <label className="flex items-center gap-2">
          <input type="radio" checked={source === "new"} onChange={() => edit(setSource)("new")} />
          新しく作る
        </label>
        {source === "new" && (
          <label className="ml-6 grid gap-1">
            <span className="text-xs text-muted-foreground">主キーの項目名</span>
            <Input value={keyLabel} onChange={(e) => edit(setKeyLabel)(e.target.value)} className="h-8 max-w-xs" />
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="radio" checked={source === "existing"} onChange={() => edit(setSource)("existing")} />
          既存のデータセットを選ぶ（項目も自動で並べます）
        </label>
        {source === "existing" && (
          <div className="ml-6 space-y-1">
            <select
              value={dataset}
              onChange={(e) => edit(setDataset)(e.target.value)}
              className="h-8 w-full max-w-xs rounded-md border bg-background px-2 text-sm"
            >
              <option value="">データセットを選ぶ…</option>
              {writable.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              全 {writable.length} 件（計算で作られたデータセットは選べません）
            </p>
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-xs text-muted-foreground">主キー</legend>
        <label className="flex items-center gap-2">
          <input type="radio" checked={keyMode === "auto"} onChange={() => edit(setKeyMode)("auto")} />
          自動で採番する（文字列＋連番）
        </label>
        {keyMode === "auto" && (
          <label className="ml-6 grid gap-1">
            <span className="text-xs text-muted-foreground">頭に付ける文字列（空でもよい）</span>
            <Input value={prefix} onChange={(e) => edit(setPrefix)(e.target.value)} placeholder="例: R-" className="h-8 max-w-xs" />
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="radio" checked={keyMode === "column"} onChange={() => edit(setKeyMode)("column")} />
          業務上のキーを入力する
        </label>
      </fieldset>

      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

      {plan && (
        <div className="space-y-2 rounded-lg border bg-card p-3">
          <div className="text-xs font-medium">作られるもの</div>
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {plan.creates.map((c) => <li key={c}>{c}</li>)}
          </ul>
          {plan.warnings.length > 0 && (
            <div role="alert" className="space-y-1 rounded border border-amber-500/50 bg-amber-500/10 p-2 text-xs">
              {plan.warnings.map((w) => <p key={w}>{w}</p>)}
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2">
        {plan ? (
          <Button size="sm" onClick={() => call("apply")} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} この内容で作る
          </Button>
        ) : (
          <Button size="sm" onClick={() => call("plan")} disabled={busy || !title.trim() || (source === "existing" && !dataset)}>
            {busy && <Loader2 className="size-4 animate-spin" />} 作られるものを確認
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => { setPurpose(""); setPlan(null); setError(""); }}>
          戻る
        </Button>
      </div>
    </div>
  );
}
