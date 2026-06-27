"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import type { AttributeType } from "@/lib/ontology/schema";

const TYPES: { value: AttributeType; label: string }[] = [
  { value: "string", label: "文字列" },
  { value: "text", label: "テキスト" },
  { value: "integer", label: "整数" },
  { value: "number", label: "数値" },
  { value: "date", label: "日付" },
  { value: "boolean", label: "真偽" },
  { value: "enum", label: "選択肢(enum)" },
];

/**
 * ノーコードの属性追加フォーム。コードを書かずに、人がオブジェクト定義に属性を足せる。
 * AI確定と同じ経路（applyOntologyDiff）を通るので、表・詳細・集計が自動で追従する。
 */
export function AddAttribute({ objectType }: { objectType: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<AttributeType>("string");
  const [optionsText, setOptionsText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setLabel("");
    setName("");
    setType("string");
    setOptionsText("");
    setError("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(name)) {
      setError("表示名と、英小文字/数字/_の機械キー（先頭は英字）が必要です。");
      return;
    }
    const options = optionsText
      .split(/[,、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (type === "enum" && options.length === 0) {
      setError("選択肢(enum)には候補を1つ以上入力してください。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/defs/attribute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          objectType,
          attribute: {
            name,
            label,
            type,
            ...(type === "enum" ? { options } : {}),
            origin: "manual",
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
        <Plus className="size-4" /> 属性を追加（ノーコード）
      </Button>
    );
  }

  return (
    <Card className="w-full">
      <CardContent className="pt-6 space-y-3">
        <div className="text-sm font-medium">
          「{objectType}」に属性を追加
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">表示名</span>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例: 医療的ケアの有無" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">機械キー（英小文字）</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: medical_care" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">型</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as AttributeType)}
              className="w-full h-9 rounded-md border bg-background px-2 text-sm"
            >
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          {type === "enum" && (
            <label className="space-y-1 text-sm">
              <span className="text-muted-foreground">選択肢（カンマ区切り）</span>
              <Input value={optionsText} onChange={(e) => setOptionsText(e.target.value)} placeholder="有, 無" />
            </label>
          )}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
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
