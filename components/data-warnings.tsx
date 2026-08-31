"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CircleAlert, Check } from "lucide-react";

/**
 * 「この画面の数字は疑わしいかもしれない」を、作業する場所に出す。
 *
 * 出すのは 2 種類:
 *  - 確定（書き戻し）済みの内容が計算結果と食い違っている
 *  - データの妥当性検証（defs/checks）に引っかかっている
 * どちらも「集計結果を信用してよいか」に直結するので、1 か所にまとめて出す。
 *
 * 自動では直さない。何が疑わしいかを示すだけで、判断は人がする。
 * 帳票にも出す（print:hidden にしない）―― 疑わしい数字のまま配るのが一番まずい。
 *
 * 「見たうえで直さない」と決めたものは確認済みにできる。消せない警告が積み上がると
 * 誰も読まなくなるため。確認はそのときの値に結びつくので、値が変われば また出る。
 */

type Stale = { pipelineId: string; sourceId: string; sourceName: string; stale: number };
type Hit = {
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

export function DataWarnings() {
  const [stale, setStale] = useState<Stale[]>([]);
  const [hits, setHits] = useState<Hit[]>([]);
  const [acking, setAcking] = useState("");

  function loadHits() {
    return fetch("/api/checks")
      .then((r) => r.json())
      .then((d: { hits?: Hit[] }) => setHits((d.hits ?? []).filter((h) => h.count > 0)))
      .catch(() => setHits([]));
  }

  useEffect(() => {
    fetch("/api/materializations")
      .then((r) => r.json())
      .then((d: { materializations?: Stale[] }) =>
        setStale((d.materializations ?? []).filter((m) => m.stale > 0)),
      )
      .catch(() => setStale([]));
    fetch("/api/checks")
      .then((r) => r.json())
      .then((d: { hits?: Hit[] }) => setHits((d.hits ?? []).filter((h) => h.count > 0)))
      .catch(() => setHits([]));
  }, []);

  /** 見たうえで直さないと判断したものを確認済みにする。理由は任意で残す。 */
  async function acknowledge(checkId: string, objectId: string) {
    const note = prompt("確認した内容を残せます（任意）。例: 内容を確認、訂正不要") ?? "";
    setAcking(objectId);
    try {
      await fetch("/api/checks/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkId, objectId, note }),
      });
      await loadHits();
    } finally {
      setAcking("");
    }
  }

  if (stale.length === 0 && hits.length === 0) return null;
  const worst = hits.some((h) => h.severity === "error") || stale.length > 0;

  return (
    <div
      className={
        "rounded-lg border px-4 py-3 text-sm space-y-2.5 " +
        (worst ? "border-destructive/40 bg-destructive/5" : "border-amber-500/40 bg-amber-500/5")
      }
    >
      {stale.map((m) => (
        <div key={m.pipelineId} className="flex items-start gap-2.5">
          <AlertTriangle className="size-4 mt-0.5 shrink-0 text-destructive" />
          <div>
            <div className="font-medium">確定済みの数字が古くなっています（{m.stale}件）</div>
            <div className="text-muted-foreground mt-0.5">
              「{m.sourceName}」を確定したあとに元データが変わりました。
              このまま集計・帳票を出すと、確定済みの部分だけ古い数字のままになります。
              <Link
                href={`/datasets?id=${encodeURIComponent(m.sourceId)}`}
                className="ml-1 underline underline-offset-2 hover:text-foreground print:hidden"
              >
                確定し直す
              </Link>
            </div>
          </div>
        </div>
      ))}

      {hits.map((h) => (
        <div key={h.id} className="flex items-start gap-2.5">
          {h.severity === "error" ? (
            <AlertTriangle className="size-4 mt-0.5 shrink-0 text-destructive" />
          ) : (
            <CircleAlert className="size-4 mt-0.5 shrink-0 text-amber-600" />
          )}
          <div>
            <div className="font-medium">
              {h.label}（{h.objectLabel} {h.count}件）
            </div>
            <div className="text-muted-foreground mt-0.5">
              {h.message}
              {h.hint && <span className="ml-1">{h.hint}</span>}
            </div>
            <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
              {h.examples.map((e) => (
                <div key={e.id} className="flex items-center gap-2">
                  <Link
                    href={`/ontology/${h.object}/${encodeURIComponent(e.id)}`}
                    className="underline underline-offset-2 hover:text-foreground print:no-underline"
                  >
                    {e.title}
                  </Link>
                  <button
                    onClick={() => acknowledge(h.id, e.id)}
                    disabled={acking === e.id}
                    className="inline-flex items-center gap-0.5 hover:text-foreground print:hidden"
                    title="見たうえで直さないと判断した、を記録する"
                  >
                    <Check className="size-3" />
                    確認済みにする
                  </button>
                </div>
              ))}
              {h.count > h.examples.length && <div>ほか{h.count - h.examples.length}件</div>}
              {h.acknowledged > 0 && <div>確認済み {h.acknowledged}件（出していません）</div>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
