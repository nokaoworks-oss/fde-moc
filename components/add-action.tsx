"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Zap, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

type Attr = { name: string; label: string; type: string; options?: string[] };

/**
 * ノーコードのアクション（機能部品）追加。状態に応じて実行できる業務操作を定義する。
 * 例: 状態=受付 のとき [調査を開始] → 状態=調査中 にする。
 */
export function AddAction({
  objectType,
  attributes,
}: {
  objectType: string;
  attributes: Attr[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [id, setId] = useState("");
  const [whenAttr, setWhenAttr] = useState("");
  const [whenVal, setWhenVal] = useState("");
  const [setAttr, setSetAttr] = useState("");
  const [setVal, setSetVal] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const attrOf = (name: string) => attributes.find((a) => a.name === name);

  function reset() {
    setLabel("");
    setId("");
    setWhenAttr("");
    setWhenVal("");
    setSetAttr("");
    setSetVal("");
    setError("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(id) || !setAttr || setVal === "") {
      setError("表示名・機械キー（英小文字始まり）・効果（属性と値）が必要です。");
      return;
    }
    if (whenAttr && whenVal === "") {
      setError("実行条件の値を入力してください。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/defs/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: {
            id,
            label,
            object: objectType,
            when: whenAttr ? [{ attribute: whenAttr, equals: whenVal }] : [],
            set: [{ attribute: setAttr, value: setVal }],
          },
        }),
      });
      if (!res.ok) {
        setError("保存に失敗しました（機械キー重複などをご確認ください）。");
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
        <Zap className="size-4" /> アクションを追加（ノーコード）
      </Button>
    );
  }

  return (
    <Card className="w-full">
      <CardContent className="pt-6 space-y-4">
        <div className="text-sm font-medium">「{objectType}」にアクションを追加</div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">表示名（ボタン）</span>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例: 交付する" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">機械キー（英小文字）</span>
            <Input value={id} onChange={(e) => setId(e.target.value)} placeholder="例: cert_issue" />
          </label>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">実行条件（任意）: この属性がこの値のときだけボタンを出す</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <AttrSelect attributes={attributes} value={whenAttr} onChange={(v) => { setWhenAttr(v); setWhenVal(""); }} placeholder="（条件なし）" />
            <ValueInput attr={attrOf(whenAttr)} value={whenVal} onChange={setWhenVal} disabled={!whenAttr} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">効果: この属性をこの値にする</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <AttrSelect attributes={attributes} value={setAttr} onChange={(v) => { setSetAttr(v); setSetVal(""); }} placeholder="（属性を選択）" />
            <ValueInput attr={attrOf(setAttr)} value={setVal} onChange={setSetVal} disabled={!setAttr} />
          </div>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Zap className="size-4" />}
            追加する
          </Button>
          <Button variant="ghost" size="sm" onClick={() => { reset(); setOpen(false); }}>
            キャンセル
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function AttrSelect({
  attributes,
  value,
  onChange,
  placeholder,
}: {
  attributes: Attr[];
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full h-9 rounded-md border bg-background px-2 text-sm"
    >
      <option value="">{placeholder}</option>
      {attributes.map((a) => (
        <option key={a.name} value={a.name}>
          {a.label}
        </option>
      ))}
    </select>
  );
}

function ValueInput({
  attr,
  value,
  onChange,
  disabled,
}: {
  attr?: Attr;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  if (attr?.type === "enum" && attr.options) {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full h-9 rounded-md border bg-background px-2 text-sm disabled:opacity-50"
      >
        <option value="">（値を選択）</option>
        {attr.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  return (
    <Input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      placeholder="値"
    />
  );
}
