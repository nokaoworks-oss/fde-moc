"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2, Loader2, AlertTriangle, CircleAlert, Pencil, Check, X, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { StyledSelect } from "@/components/ui/styled-select";
import { ConditionEditor } from "@/components/condition-editor";
import { generateId } from "@/lib/utils";
import type { CheckDef, ConditionDef } from "@/lib/ontology/schema";

/**
 * データの妥当性検証ルールの編集。
 *
 * 「取り込んだ値を正しいと前提にしない」は良い原則だが、これまで実践できるのは
 * 定義ファイルを手書きできる人だけだった。疑う仕組みを作るのが一部の人にしか
 * できないなら、原則は絵に描いた餅になる。
 *
 * 見つけても自動では直さない ―― だからこそ、保存する前に「今なら何件当てはまるか」を
 * 見せる。当てはまり過ぎるルールを保存すると、消せない警告が積み上がるだけになる。
 */

type Attr = { name: string; label: string };
type ObjType = { type: string; label: string; attributes: Attr[] };
type Hit = { id: string; count: number; acknowledged: number };
type Ack = { objectId: string; actor: string; at: string; note: string };

const SEVERITY: [string, string][] = [
  ["warn", "要確認（黄色）"],
  ["error", "誤りの可能性が高い（赤）"],
];

const blank = (objects: ObjType[]): CheckDef => ({
  id: generateId("chk_"),
  label: "",
  object: objects[0]?.type ?? "",
  when: [{ attribute: objects[0]?.attributes[0]?.name ?? "", op: "eq", value: "" }],
  severity: "warn",
  message: "",
});

export function ChecksPanel() {
  const [checks, setChecks] = useState<CheckDef[]>([]);
  const [hits, setHits] = useState<Hit[]>([]);
  const [objects, setObjects] = useState<ObjType[]>([]);
  const [editing, setEditing] = useState<CheckDef | null>(null);
  const [busy, setBusy] = useState(false);
  /** 確認済みの中身を開いているルール（取り消しはここから）。 */
  const [openAcks, setOpenAcks] = useState<{ id: string; acks: Ack[] } | null>(null);

  async function load() {
    const [c, reg] = await Promise.all([
      fetch("/api/checks").then((r) => r.json()),
      fetch("/api/registry").then((r) => r.json()),
    ]);
    setChecks(c.checks ?? []);
    setHits(c.hits ?? []);
    setObjects(reg.objects ?? []);
  }
  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/checks").then((r) => r.json()),
      fetch("/api/registry").then((r) => r.json()),
    ]).then(([c, reg]) => {
      if (!active) return;
      setChecks(c.checks ?? []);
      setHits(c.hits ?? []);
      setObjects(reg.objects ?? []);
    });
    return () => {
      active = false;
    };
  }, []);

  async function remove(id: string, label: string) {
    if (!confirm(`検証ルール「${label}」を削除します。よろしいですか？`)) return;
    setBusy(true);
    try {
      await fetch(`/api/checks?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function fetchAcks(id: string): Promise<Ack[]> {
    const d = (await (await fetch(`/api/checks/ack?id=${encodeURIComponent(id)}`)).json()) as {
      acks?: Ack[];
    };
    return d.acks ?? [];
  }

  async function toggleAcks(id: string) {
    if (openAcks?.id === id) return setOpenAcks(null);
    setOpenAcks({ id, acks: await fetchAcks(id) });
  }

  /** 確認を取り消す（また「要確認」に戻る）。 */
  async function undoAck(checkId: string, objectId: string) {
    await fetch(
      `/api/checks/ack?id=${encodeURIComponent(checkId)}&objectId=${encodeURIComponent(objectId)}`,
      { method: "DELETE" },
    );
    setOpenAcks({ id: checkId, acks: await fetchAcks(checkId) });
    await load();
  }

  const hitOf = (id: string) => hits.find((h) => h.id === id)?.count ?? 0;
  const ackedOf = (id: string) => hits.find((h) => h.id === id)?.acknowledged ?? 0;
  const labelOfType = (t: string) => objects.find((o) => o.type === t)?.label ?? t;

  return (
    <Card>
      <CardContent className="py-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-medium">データの妥当性検証</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              「入力された値そのものが妥当か」を疑うルール。見つけても自動では直さず、
              業務アプリと帳票に「要確認」として出します。
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            disabled={objects.length === 0}
            onClick={() => setEditing(blank(objects))}
          >
            <Plus className="size-4" />
            ルールを追加
          </Button>
        </div>

        {checks.length === 0 && (
          <p className="text-xs text-muted-foreground">
            まだルールがありません。「借方の科目なのに残高が貸方にある」のような、
            構造では分からない疑わしさを宣言できます。
          </p>
        )}

        <div className="divide-y rounded border">
          {checks.map((c) => {
            const n = hitOf(c.id);
            const acked = ackedOf(c.id);
            return (
              <div key={c.id} className="px-3 py-2 text-sm">
              <div className="flex items-start gap-2.5">
                {c.severity === "error" ? (
                  <AlertTriangle className="size-4 mt-0.5 shrink-0 text-destructive" />
                ) : (
                  <CircleAlert className="size-4 mt-0.5 shrink-0 text-amber-600" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{c.label}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {labelOfType(c.object)} ／{" "}
                    {c.when
                      .map(
                        (w) =>
                          `${w.attribute} ${w.op}${w.valueAttribute ? ` ${w.valueAttribute}` : w.value ? ` ${w.value}` : ""}`,
                      )
                      .join(" かつ ")}
                  </div>
                </div>
                <span
                  className={
                    "text-xs tabular-nums shrink-0 " +
                    (n > 0 ? "text-foreground font-medium" : "text-muted-foreground")
                  }
                >
                  {n > 0 ? `${n}件` : "該当なし"}
                </span>
                <button
                  onClick={() => setEditing(c)}
                  className="text-muted-foreground hover:text-foreground shrink-0"
                  aria-label="編集"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  onClick={() => remove(c.id, c.label)}
                  disabled={busy}
                  className="text-muted-foreground hover:text-destructive shrink-0"
                  aria-label="削除"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>

              {acked > 0 && (
                <div className="mt-1 pl-6.5 text-xs">
                  <button
                    onClick={() => toggleAcks(c.id)}
                    className="text-muted-foreground hover:text-foreground underline underline-offset-2"
                  >
                    確認済み {acked}件
                  </button>
                  {openAcks?.id === c.id && (
                    <div className="mt-1 space-y-0.5">
                      {openAcks.acks.map((a) => (
                        <div key={a.objectId} className="flex items-center gap-2 text-muted-foreground">
                          <span className="truncate">{a.objectId}</span>
                          {a.note && <span className="truncate">「{a.note}」</span>}
                          <span className="shrink-0">{a.actor}</span>
                          <button
                            onClick={() => undoAck(c.id, a.objectId)}
                            className="inline-flex items-center gap-0.5 shrink-0 hover:text-foreground"
                          >
                            <Undo2 className="size-3" />
                            取り消す
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              </div>
            );
          })}
        </div>

        {editing && (
          <CheckEditor
            value={editing}
            objects={objects}
            onSaved={async () => {
              setEditing(null);
              await load();
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </CardContent>
    </Card>
  );
}

function CheckEditor({
  value,
  objects,
  onSaved,
  onClose,
}: {
  value: CheckDef;
  objects: ObjType[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [def, setDef] = useState<CheckDef>(value);
  const [preview, setPreview] = useState<{ count: number; examples: { title: string }[] } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const attrs = objects.find((o) => o.type === def.object)?.attributes ?? [];
  const ready = def.label.trim() !== "" && def.message.trim() !== "" && def.when.length > 0;

  async function tryIt() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/checks/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // 下見なので、まだ埋めていない項目は仮の値で通す
        body: JSON.stringify({ ...def, label: def.label || "（下見）", message: def.message || "（下見）" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "試せませんでした");
        return;
      }
      setPreview(data);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/checks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(def),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "保存に失敗しました");
        return;
      }
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-auto"
      onClick={onClose}
    >
      <Card className="w-full max-w-2xl my-4" onClick={(e) => e.stopPropagation()}>
        <CardContent className="pt-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">検証ルール</div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </button>
          </div>

          <label className="grid gap-1">
            <span className="text-xs text-muted-foreground">ルールの名前（一覧と警告の見出しに出ます）</span>
            <Input
              value={def.label}
              onChange={(e) => setDef({ ...def, label: e.target.value })}
              placeholder="例: 借方科目が貸方残高"
              className="h-9 text-sm"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">何を調べるか</span>
              <StyledSelect
                value={def.object}
                onChange={(v) => {
                  const o = objects.find((x) => x.type === v);
                  setDef({
                    ...def,
                    object: v,
                    when: [{ attribute: o?.attributes[0]?.name ?? "", op: "eq", value: "" }],
                  });
                  setPreview(null);
                }}
                options={objects.map((o) => [o.type, o.label])}
              />
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">見つけたときの扱い</span>
              <StyledSelect
                value={def.severity}
                onChange={(v) => setDef({ ...def, severity: v as CheckDef["severity"] })}
                options={SEVERITY}
              />
            </label>
          </div>

          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">
              すべてに当てはまるものを「疑わしい」とみなす
            </span>
            <ConditionEditor
              conditions={def.when as ConditionDef[]}
              onChange={(w) => {
                setDef({ ...def, when: w });
                setPreview(null);
              }}
              fields={attrs}
              allowFieldCompare
              emptyHint="条件がないと全件が当てはまってしまいます"
            />
          </div>

          <label className="grid gap-1">
            <span className="text-xs text-muted-foreground">何がおかしいと考えられるか</span>
            <Input
              value={def.message}
              onChange={(e) => setDef({ ...def, message: e.target.value })}
              placeholder="例: 借方の科目ですが残高が貸方に立っています。"
              className="h-9 text-sm"
            />
          </label>

          <label className="grid gap-1">
            <span className="text-xs text-muted-foreground">確認の手がかり（任意）</span>
            <Input
              value={def.hint ?? ""}
              onChange={(e) => setDef({ ...def, hint: e.target.value || undefined })}
              placeholder="例: 相手科目の選び方が実態と合っているか確認してください。"
              className="h-9 text-sm"
            />
          </label>

          {preview && (
            <div className="rounded border bg-muted/30 px-3 py-2 text-xs">
              <span className="font-medium">
                いまのデータでは {preview.count}件 が当てはまります
              </span>
              {preview.count > 0 && (
                <span className="text-muted-foreground">
                  {" "}
                  ── 例: {preview.examples.map((e) => e.title).join("、")}
                </span>
              )}
              {preview.count === 0 && (
                <span className="text-muted-foreground"> ── 今は何も引っかかりません</span>
              )}
            </div>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={tryIt} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              保存せずに試す
            </Button>
            <Button size="sm" onClick={save} disabled={busy || !ready}>
              <Check className="size-4" />
              保存する
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose}>
              やめる
            </Button>
            {!ready && (
              <span className="text-xs text-muted-foreground self-center">
                名前と「何がおかしいか」は必須です
              </span>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
