"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ChevronRight, CircleAlert } from "lucide-react";

export type Hit = {
  id: string;
  label: string;
  severity: "warn" | "error";
  message: string;
  hint?: string;
  objectLabel: string;
  object: string;
  count: number;
  acknowledged: number;
  examples: { id: string; title: string }[];
};

export async function fetchCheckHits(): Promise<Hit[]> {
  const r = await fetch("/api/checks/hits");
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = (await r.json()) as { hits?: Hit[] };
  return (d.hits ?? []).filter((h) => h.count > 0);
}

export function CheckHitsPanel() {
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acking, setAcking] = useState("");

  const load = useCallback(async () => {
    try {
      setHits(await fetchCheckHits());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function acknowledge(checkId: string, objectId: string) {
    const note = prompt("確認した内容を残せます（任意）。例: 内容を確認、訂正不要") ?? "";
    setAcking(objectId);
    try {
      const r = await fetch("/api/checks/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkId, objectId, note }),
      });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string })?.error ?? `HTTP ${r.status}`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAcking("");
    }
  }

  const total = hits?.reduce((s, h) => s + h.count, 0) ?? 0;

  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-base font-semibold">
          データの妥当性検証
          {hits && hits.length > 0 && (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              全 {hits.length} 項目・計 {total.toLocaleString("ja-JP")} 件
            </span>
          )}
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          検証ルールに当てはまったデータです。システムは直しません。内容を見て、データを直すか、
          直さないと決めて「確認済み」にしてください。
        </p>
      </div>

      {error ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          検証の結果を読めませんでした（{error}）。
        </p>
      ) : !hits ? (
        <p className="text-sm text-muted-foreground">読込中…</p>
      ) : hits.length === 0 ? (
        <p className="text-sm text-muted-foreground">要確認のデータはありません。</p>
      ) : (
        <div className="divide-y rounded-lg border">
          {hits.map((h) => (
            <details key={h.id} className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3 py-2 text-sm hover:bg-accent/40">
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                {h.severity === "error" ? (
                  <AlertTriangle className="size-4 shrink-0 text-destructive" aria-label="エラー" />
                ) : (
                  <CircleAlert className="size-4 shrink-0 text-amber-600" aria-label="警告" />
                )}
                <span className="min-w-0 flex-1 font-medium">{h.label}</span>
                {}
                <span className="hidden shrink-0 text-xs text-muted-foreground @2xl:block">{h.objectLabel}</span>
                <span className="w-14 shrink-0 text-right text-sm tabular-nums">{h.count} 件</span>
              </summary>
              <div className="space-y-2 px-3 pb-3 pl-12 text-sm">
                <p className="text-xs text-muted-foreground">対象: {h.objectLabel}</p>
                <p className="text-muted-foreground">
                  {h.message}
                  {h.hint && <span className="ml-1">{h.hint}</span>}
                </p>
                <ul className="space-y-0.5 text-xs">
                  {h.examples.map((e) => (
                    <li key={e.id} className="flex items-center gap-2">
                      <Link
                        href={`/ontology/${h.object}/${encodeURIComponent(e.id)}`}
                        className="underline underline-offset-2 hover:text-foreground"
                      >
                        {e.title}
                      </Link>
                      <button
                        onClick={() => acknowledge(h.id, e.id)}
                        disabled={acking === e.id}
                        className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground"
                        title="見たうえで直さないと判断した、を記録する"
                      >
                        <Check className="size-3" />
                        確認済みにする
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  {h.count > h.examples.length && `ほか ${h.count - h.examples.length} 件（先頭 ${h.examples.length} 件だけ並べています）`}
                  {h.acknowledged > 0 && `${h.count > h.examples.length ? "　" : ""}確認済み ${h.acknowledged} 件（出していません）`}
                </p>
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
