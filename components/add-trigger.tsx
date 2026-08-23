"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Workflow, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { AttrSelect, ValueInput } from "@/components/attr-value-inputs";
import { StyledSelect } from "@/components/ui/styled-select";

type Attr = { name: string; label: string; type: string; options?: string[] };
type Effect = { value: string; label: string }; // value = "action:<id>" | "flow:<id>"

/** 発火イベントの選択肢（拡張ポイント: schema の triggerEvent と対応）。 */
const EVENTS = [
  { value: "object.created", label: "オブジェクトが作成されたとき" },
  { value: "object.changed", label: "属性が特定の値に変化したとき" },
  { value: "dataset.updated", label: "データセットが更新されたとき" },
  { value: "webhook", label: "外部API連携で呼ばれたとき（Webhook）" },
  { value: "schedule", label: "定期監視（スケジュール）" },
] as const;

/**
 * ノーコードのトリガー（自動化部品）追加。「(イベント × フィルタ) → 後続処理」を宣言する。
 * 例: 状態=承認済 に変化したとき → 既存の「通知する」アクションを自動実行。
 */
export function AddTrigger({
  objectType,
  attributes,
  effects,
}: {
  objectType: string;
  attributes: Attr[];
  effects: Effect[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [id, setId] = useState("");
  const [event, setEvent] = useState<string>("object.changed");
  const [dataset, setDataset] = useState("");
  const [whenAttr, setWhenAttr] = useState("");
  const [whenVal, setWhenVal] = useState("");
  const [effect, setEffect] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const attrOf = (name: string) => attributes.find((a) => a.name === name);

  function reset() {
    setLabel("");
    setId("");
    setEvent("object.changed");
    setDataset("");
    setWhenAttr("");
    setWhenVal("");
    setEffect("");
    setError("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(id) || !effect) {
      setError("表示名・機械キー（英小文字始まり）・後続処理が必要です。");
      return;
    }
    if (event === "dataset.updated" && !dataset.trim()) {
      setError("監視するデータセットIDを入力してください。");
      return;
    }
    if (whenAttr && whenVal === "") {
      setError("フィルタ条件の値を入力してください。");
      return;
    }

    const on: Record<string, unknown> = { on: event, object: objectType };
    if (event === "dataset.updated") on.dataset = dataset.trim();
    if (event === "schedule") on.every = "hourly";

    const [kind, ref] = effect.split(":");
    const effectPayload =
      kind === "action" ? { kind: "action", action: ref } : { kind: "flow", flow: ref };

    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/defs/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trigger: {
            id,
            label,
            on,
            when: whenAttr ? [{ attribute: whenAttr, equals: whenVal }] : [],
            effect: effectPayload,
          },
        }),
      });
      if (!res.ok) {
        setError("保存に失敗しました（機械キー重複・未知のアクション等をご確認ください）。");
        return;
      }
      reset();
      setOpen(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Workflow className="size-4" /> トリガーを追加（ノーコード）
      </Button>
    );
  }

  const filterable = event !== "dataset.updated"; // どのイベントでも when は使えるが UI は共通

  return (
    <Card className="w-full">
      <CardContent className="pt-6 space-y-4">
        <div className="text-sm font-medium">「{objectType}」にトリガーを追加</div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">表示名</span>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="表示名" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">機械キー（英小文字）</span>
            <Input value={id} onChange={(e) => setId(e.target.value)} placeholder="snake_case" />
          </label>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">発火イベント（いつ）</div>
          <StyledSelect
            value={event}
            onChange={setEvent}
            options={EVENTS.map((ev) => [ev.value, ev.label] as [string, string])}
          />
          {event === "dataset.updated" && (
            <Input
              value={dataset}
              onChange={(e) => setDataset(e.target.value)}
              placeholder="監視するデータセットID"
            />
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">
            フィルタ条件（任意）: 対象の属性がこの値のときだけ発火
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <AttrSelect
              attributes={attributes}
              value={whenAttr}
              onChange={(v) => {
                setWhenAttr(v);
                setWhenVal("");
              }}
              placeholder="（条件なし）"
              disabled={!filterable}
            />
            <ValueInput attr={attrOf(whenAttr)} value={whenVal} onChange={setWhenVal} disabled={!whenAttr} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">後続処理（何をする）: 既存の部品を実行</div>
          <StyledSelect
            value={effect}
            onChange={setEffect}
            options={[["", "（アクション/フローを選択）"], ...effects.map((ef) => [ef.value, ef.label] as [string, string])]}
          />
          {effects.length === 0 && (
            <p className="text-xs text-muted-foreground">
              先に「アクションを追加」で後続処理となる部品を作成してください。
            </p>
          )}
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Workflow className="size-4" />}
            追加する
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              reset();
              setOpen(false);
            }}
          >
            キャンセル
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
