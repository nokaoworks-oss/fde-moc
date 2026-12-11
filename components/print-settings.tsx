"use client";

import { useEffect, useState } from "react";
import { Building2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * 帳票の共通見出し（発行元・注記）の設定。
 * 帳票は「どの組織の、いつのものか」が分からないと成立しないので、帳票画面から直接直せるようにする。
 * 業務非依存なので、どの帳票にも同じ見出しが載る。
 */
export function PrintSettings({ organization }: { organization: string }) {
  const [org, setOrg] = useState(organization);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch("/api/defs/print")
      .then((r) => r.json())
      .then((d) => setNote(d.settings?.note ?? ""))
      .catch(() => setNote(""));
  }, [open]);

  async function save() {
    setBusy(true);
    try {
      await fetch("/api/defs/print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organization: org, note }),
      });
      location.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="print:hidden">
      <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)}>
        <Building2 className="size-4" />
        {organization || "発行元を設定"}
      </Button>
      {open && (
        <span className="inline-flex flex-wrap items-center gap-2 ml-2">
          <Input
            value={org}
            onChange={(e) => setOrg(e.target.value)}
            placeholder="法人名・団体名"
            className="h-8 w-56"
          />
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="欄外の注記（任意）"
            className="h-8 w-56"
          />
          <Button size="sm" onClick={save} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}保存
          </Button>
        </span>
      )}
    </span>
  );
}
