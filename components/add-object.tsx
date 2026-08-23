"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

/**
 * ノーコードのオブジェクト型作成フォーム。まっさらな基盤から最初の型を立ち上げる入口。
 * 作成直後は属性・リンクを持たない空の型。属性/リンク/アクションは既存フローで後付けする。
 */
export function AddObject() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setLabel("");
    setName("");
    setError("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(name)) {
      setError("表示名と、英小文字/数字/_の機械キー（先頭は英字）が必要です。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/defs/object", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: name, label }),
      });
      if (!res.ok) {
        setError("保存に失敗しました（機械キー重複などをご確認ください）。");
        return;
      }
      reset();
      setOpen(false);
      router.push(`/ontology?type=${name}`);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> オブジェクト型を追加（ノーコード）
      </Button>
    );
  }

  return (
    <Card className="w-full">
      <CardContent className="pt-6 space-y-3">
        <div className="text-sm font-medium">オブジェクト型を新規作成</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">表示名</span>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="表示名"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">機械キー（英小文字）</span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="snake_case"
            />
          </label>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            作成する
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
