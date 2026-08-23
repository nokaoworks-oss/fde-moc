"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Network, Loader2, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AttributeType } from "@/lib/ontology/schema";

type Column = { name: string; type: AttributeType };
type ObjType = { type: string; label: string; links: { name: string; label: string; to: string }[] };
type MapRow = { column: string; attribute: string; include: boolean };

/**
 * オブジェクト化パネル: データセットをオントロジー（オブジェクト型＋インスタンス）に載せる。
 * 定義は defs/pipelines に保存され、元データ更新時に連鎖再実行される（宣言パイプライン最終段）。
 */
export function ObjectifyPanel({
  datasetId,
  datasetName,
  columns,
  onClose,
}: {
  datasetId: string;
  datasetName: string;
  columns: Column[];
  onClose: () => void;
}) {
  const [types, setTypes] = useState<ObjType[]>([]);
  const [target, setTarget] = useState(""); // 既存type or ""（新規）
  const [newType, setNewType] = useState("");
  const [newLabel, setNewLabel] = useState(datasetName);
  const [idColumn, setIdColumn] = useState(columns[0]?.name ?? "");
  const [map, setMap] = useState<MapRow[]>(
    columns.map((c) => ({ column: c.name, attribute: c.name, include: true })),
  );
  const [linkMap, setLinkMap] = useState<{ link: string; column: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ target: string; count: number } | null>(null);

  useEffect(() => {
    fetch("/api/registry")
      .then((r) => r.json())
      .then((d) =>
        setTypes(
          (d.objects ?? []).map((o: { type: string; label: string; links?: ObjType["links"] }) => ({
            type: o.type,
            label: o.label,
            links: o.links ?? [],
          })),
        ),
      )
      .catch(() => setTypes([]));
  }, []);

  const targetType = types.find((t) => t.type === target);
  const links = targetType?.links ?? [];

  async function run() {
    const finalTarget = target || newType;
    if (!finalTarget || !/^[a-z][a-z0-9_]*$/.test(finalTarget)) {
      setError("対象の型（既存を選ぶか、新規の機械キー英小文字）を指定してください");
      return;
    }
    const mapped = map.filter((m) => m.include && m.attribute.trim());
    if (!idColumn || mapped.length === 0) {
      setError("ID列と、対応づける属性を1つ以上指定してください");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/datasets/objectify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: `${datasetName} のオントロジー化`,
          source: datasetId,
          target: finalTarget,
          ...(target ? {} : { targetLabel: newLabel.trim() || finalTarget }),
          idColumn,
          map: mapped.map((m) => ({ attribute: m.attribute.trim(), column: m.column })),
          linkMap: linkMap.filter((l) => l.link && l.column),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "オブジェクト化に失敗しました");
        return;
      }
      setDone({ target: data.target, count: data.count });
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Card className="border-primary/40">
        <CardContent className="py-4 flex items-center gap-3 text-sm">
          <Check className="size-4 text-primary" />
          <span>
            {done.count} 件をオントロジーに登録しました。以後、元データ更新時に自動で再実行されます。
          </span>
          <Link href={`/ontology?type=${done.target}`} className="text-primary underline underline-offset-2">
            オントロジーで確認
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-primary/40">
      <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm flex items-center gap-2">
          <Network className="size-4" /> オントロジー化: {datasetName}
        </CardTitle>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="閉じる">
          <X className="size-4" />
        </button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span className="text-muted-foreground text-xs">対象オブジェクト型</span>
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="">（新規作成）</option>
              {types.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}（{t.type}）
                </option>
              ))}
            </select>
          </label>
          {!target && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="text-muted-foreground text-xs">新規の機械キー（英小文字）</span>
                <Input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="snake_case" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="text-muted-foreground text-xs">表示名</span>
                <Input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="表示名" />
              </label>
            </div>
          )}
        </div>

        <label className="grid gap-1 text-sm max-w-xs">
          <span className="text-muted-foreground text-xs">インスタンスIDにする列</span>
          <select
            value={idColumn}
            onChange={(e) => setIdColumn(e.target.value)}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          >
            {columns.map((c) => (
              <option key={c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
        </label>

        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">列 → 属性（無い属性は自動作成・出所=パイプライン）</div>
          <div className="rounded-lg border divide-y">
            {map.map((m, i) => (
              <div key={m.column} className="flex items-center gap-3 px-3 py-1.5">
                <input
                  type="checkbox"
                  checked={m.include}
                  onChange={(e) => setMap((ms) => ms.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))}
                />
                <span className="text-xs text-muted-foreground w-40 truncate">{m.column}</span>
                <span className="text-xs text-muted-foreground">→</span>
                <Input
                  value={m.attribute}
                  disabled={!m.include}
                  onChange={(e) => setMap((ms) => ms.map((x, j) => (j === i ? { ...x, attribute: e.target.value } : x)))}
                  className="h-7 text-xs max-w-48"
                />
              </div>
            ))}
          </div>
        </div>

        {target && links.length > 0 && (
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">リンク（参照先ID） ← 列</div>
            {links.map((l) => (
              <div key={l.name} className="flex items-center gap-2">
                <span className="text-xs w-40 truncate">{l.label}（→{l.to}）</span>
                <select
                  value={linkMap.find((x) => x.link === l.name)?.column ?? ""}
                  onChange={(e) =>
                    setLinkMap((xs) => [
                      ...xs.filter((x) => x.link !== l.name),
                      ...(e.target.value ? [{ link: l.name, column: e.target.value }] : []),
                    ])
                  }
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="">（なし）</option>
                  {columns.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <Button size="sm" onClick={run} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Network className="size-4" />}
          オントロジーに登録する
        </Button>
      </CardContent>
    </Card>
  );
}
