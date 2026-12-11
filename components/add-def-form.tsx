"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/**
 * 「オブジェクト型に○○を足す」ノーコードのフォーム（属性・関係・アクション・トリガー共通）。
 *
 * 4 画面とも、**違うのは入力欄と送り先だけ**で、
 * 開閉・保存中・エラー表示・保存後の再読込は同じだった。
 * 同じものを 4 つ持つと、直すときに 1 つ忘れる（実際に文言がずれていた）。
 *
 * 入力欄は children で渡す。中身を知らないので、検証と組み立ては `submit` に任せる
 * ―― **文字列を返すとそれが赤字になり、`null` を返すと閉じて画面を更新する。**
 */
export function AddDefForm({
  icon: Icon,
  trigger,
  title,
  submitLabel = "追加する",
  onReset,
  submit,
  children,
}: {
  icon: LucideIcon;
  /** 閉じているときのボタン文言。 */
  trigger: string;
  title: string;
  submitLabel?: string;
  /** 入力欄を初期値に戻す（この部品は中身を知らないので、呼ぶだけ）。 */
  onReset: () => void;
  /** 検証して送る。戻り値が文字列ならエラーとして出し、`null` なら成功。 */
  submit: () => Promise<string | null>;
  children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function close() {
    onReset();
    setError("");
    setOpen(false);
  }

  async function run() {
    setSaving(true);
    setError("");
    try {
      const err = await submit();
      if (err) {
        setError(err);
        return;
      }
      close();
      router.refresh();
    } catch (e) {
      // **黙って戻らない。** 通信が落ちたとき、以前は回転が止まるだけで
      // 何も出さなかったので、押した人には「効いたのかどうか」が分からなかった
      setError(
        `保存できませんでした（${e instanceof Error ? e.message : "通信エラー"}）。通信を確かめて、もう一度お試しください。`,
      );
    } finally {
      setSaving(false);
    }
  }

  if (!open)
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Icon className="size-4" /> {trigger}
      </Button>
    );

  return (
    <Card className="w-full">
      <CardContent className="space-y-3 pt-6">
        <div className="text-sm font-medium">{title}</div>
        {children}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={run} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {submitLabel}
          </Button>
          <Button variant="ghost" size="sm" onClick={close}>
            キャンセル
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** 入力欄の並び。2 列で折り返す。節に分けたいものは `Fields` を複数置く。 */
export function Fields({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

/**
 * 節の見出し（アクション・トリガーのように入力欄が段に分かれるもの）。
 * 既定では中身を 2 列に並べる。1 つだけ置きたいときは `grid={false}`。
 */
export function Section({
  hint,
  grid = true,
  children,
}: {
  hint: string;
  grid?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="text-xs text-muted-foreground">{hint}</div>
      {grid ? <Fields>{children}</Fields> : children}
    </div>
  );
}

/** 入力欄 1 つ分の枠。4 画面で同じ形だったので、ここに 1 つだけ置く。 */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="space-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** 表示名のような 1 行入力。`Field` と `Input` の組み合わせが大半なので短く書けるようにする。 */
export function TextField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <Field label={label}>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </Field>
  );
}

/**
 * 定義を足す POST。**失敗したら文字列を返す**（`AddDefForm.submit` がそのまま出す）。
 * 口が返した理由をそのまま見せる ―― 画面で言い換えると、直し方が分からなくなる。
 */
export async function postDef(endpoint: string, body: unknown, fallback: string): Promise<string | null> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) return null;
  const data: unknown = await res.json().catch(() => null);
  const msg =
    data && typeof data === "object" && "error" in data ? String(data.error) : "";
  return msg || fallback;
}
