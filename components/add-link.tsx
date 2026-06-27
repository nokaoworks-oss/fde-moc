"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

/**
 * ノーコードの関係（リンク型）追加。相手オブジェクト・名称・多重度を選んで定義に足す。
 * 追加後、取込画面の「リンク←列」で結合キー列を割り当てて取込めば関係が張られる。
 */
export function AddLink({
  objectType,
  objects,
}: {
  objectType: string;
  objects: { type: string; label: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [to, setTo] = useState("");
  const [cardinality, setCardinality] = useState<"one" | "many">("one");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setLabel("");
    setName("");
    setTo("");
    setCardinality("one");
    setError("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(name) || !to) {
      setError("表示名・機械キー（英小文字始まり）・相手オブジェクトが必要です。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/defs/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          objectType,
          link: { name, label, to, cardinality },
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
        <Link2 className="size-4" /> 関係を追加（ノーコード）
      </Button>
    );
  }

  return (
    <Card className="w-full">
      <CardContent className="pt-6 space-y-3">
        <div className="text-sm font-medium">「{objectType}」に関係を追加</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">表示名</span>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例: 担当職員" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">機械キー（英小文字）</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: staff" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">相手オブジェクト</span>
            <select
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="">（選択）</option>
              {objects.map((o) => (
                <option key={o.type} value={o.type}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">多重度</span>
            <select
              value={cardinality}
              onChange={(e) => setCardinality(e.target.value as "one" | "many")}
              className="w-full h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="one">1対1（one）</option>
              <option value="many">1対多（many）</option>
            </select>
          </label>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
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
