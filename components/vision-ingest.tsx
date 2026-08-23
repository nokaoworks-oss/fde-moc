"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ScanText, Loader2, Check, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { generateId } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

type ObjType = { type: string; label: string };
type Field = { attribute: string; label: string; value: string | number | boolean };
type Extraction = { object: string; objectLabel: string; fields: Field[]; note?: string };

/**
 * 非構造化取込（PDF/画像 Vision）。書類をアップロード → AI(Vision)が対象オブジェクトの
 * 属性を抽出 → 確認・修正して取り込む。抽出対象は defs の属性定義から決まる（schema-driven）。
 */
export function VisionIngest() {
  const [objects, setObjects] = useState<ObjType[]>([]);
  const [object, setObject] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [committed, setCommitted] = useState<{ object: string; id: string; datasetName?: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/registry")
      .then((r) => r.json())
      .then((reg) => {
        const objs: ObjType[] = (reg.objects ?? []).map((o: ObjType) => ({
          type: o.type,
          label: o.label,
        }));
        setObjects(objs);
        if (objs[0]) setObject(objs[0].type);
      });
  }, []);

  async function extract() {
    if (!file || !object) return;
    setBusy(true);
    setExtraction(null);
    setCommitted(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("object", object);
      const res: Extraction = await (
        await fetch("/api/ingest/vision", { method: "POST", body: fd })
      ).json();
      setExtraction(res);
      setValues(Object.fromEntries(res.fields.map((f) => [f.attribute, String(f.value)])));
      setId(`${object}-${generateId("", 5)}`);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!extraction || !id.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/ingest/vision/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          object: extraction.object,
          id: id.trim(),
          fields: Object.entries(values).map(([attribute, value]) => ({ attribute, value })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error ?? "取り込みに失敗しました");
        return;
      }
      setCommitted({ object: extraction.object, id: id.trim(), datasetName: data.datasetName });
      setExtraction(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <Card>
        <CardContent className="py-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">取り込み先オブジェクト</label>
            <select
              value={object}
              onChange={(e) => setObject(e.target.value)}
              className="w-full h-9 rounded-md border bg-background px-3 text-sm"
            >
              {objects.map((o) => (
                <option key={o.type} value={o.type}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">書類（画像 / PDF）</label>
            <Input
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="h-9"
            />
          </div>

          <Button onClick={extract} disabled={!file || busy} size="sm">
            {busy && !extraction ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ScanText className="size-4" />
            )}
            AIで抽出
          </Button>
        </CardContent>
      </Card>

      {extraction && (
        <Card>
          <CardContent className="py-5 space-y-4">
            <div className="text-sm font-medium">
              抽出結果 — {extraction.objectLabel}
              <span className="text-muted-foreground font-normal ml-2 text-xs">
                確認・修正して取り込んでください
              </span>
            </div>
            {extraction.note && (
              <p className="text-xs text-muted-foreground">{extraction.note}</p>
            )}

            {extraction.fields.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                抽出できる項目がありませんでした。
              </p>
            ) : (
              <div className="space-y-2.5">
                {extraction.fields.map((f) => (
                  <div key={f.attribute} className="grid grid-cols-3 items-center gap-3">
                    <label className="text-sm text-muted-foreground">{f.label}</label>
                    <Input
                      value={values[f.attribute] ?? ""}
                      onChange={(e) =>
                        setValues((v) => ({ ...v, [f.attribute]: e.target.value }))
                      }
                      className="col-span-2 h-9"
                    />
                  </div>
                ))}
                <div className="grid grid-cols-3 items-center gap-3 pt-2 border-t">
                  <label className="text-sm text-muted-foreground">ID</label>
                  <Input
                    value={id}
                    onChange={(e) => setId(e.target.value)}
                    className="col-span-2 h-9 font-mono"
                  />
                </div>
              </div>
            )}

            <Button onClick={commit} disabled={busy || !id.trim()} size="sm">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              取り込む
            </Button>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
      )}

      {committed && (
        <div className="rounded-lg border border-primary/50 px-4 py-3 text-sm flex items-center gap-2 flex-wrap">
          <Check className="size-4 text-primary" />
          {committed.datasetName ? (
            <span>
              データセット「{committed.datasetName}」に取り込み、オブジェクト化しました。
            </span>
          ) : (
            <span>取り込みました。</span>
          )}
          <Link
            href={`/ontology/${committed.object}/${committed.id}`}
            className="text-primary underline underline-offset-2"
          >
            {committed.id} を開く
          </Link>
        </div>
      )}
    </div>
  );
}
