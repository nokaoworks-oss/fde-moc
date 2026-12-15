"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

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
  trigger: string;
  title: string;
  submitLabel?: string;
  onReset: () => void;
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

export function Fields({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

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

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="space-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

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
