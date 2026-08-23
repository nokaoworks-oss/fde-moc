"use client";

import { useState } from "react";
import { FileText, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type RenderedField = { label: string; value: string };
type RenderedDocument = {
  id: string;
  label: string;
  fields: RenderedField[];
  note?: string;
};

/**
 * 発行可能な帳票／通知を一覧表示し、クリックで印刷可能なプレビューを開く。
 * 中身はサーバ側で defs から描画済み（RenderedDocument）。ここでは表示と印刷のみ。
 */
export function DocumentBar({ documents }: { documents: RenderedDocument[] }) {
  const [open, setOpen] = useState<RenderedDocument | null>(null);

  return (
    <div className="flex flex-wrap gap-2">
      {documents.map((d) => (
        <Button
          key={d.id}
          size="sm"
          variant="outline"
          onClick={() => setOpen(d)}
        >
          <FileText className="size-4" />
          {d.label}
        </Button>
      ))}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 print:static print:bg-transparent print:p-0"
          onClick={() => setOpen(null)}
        >
          <div
            id="print-doc"
            className="w-full max-w-lg rounded-lg border bg-background shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-6 py-4 print:hidden">
              <div className="text-sm font-medium">{open.label}</div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="size-4" /> 印刷
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>
                  <X className="size-4" />
                </Button>
              </div>
            </div>

            <div className="px-8 py-8">
              <h2 className="text-center font-serif text-xl tracking-wide">
                {open.label}
              </h2>
              <dl className="mt-8 divide-y">
                {open.fields.map((f) => (
                  <div key={f.label} className="grid grid-cols-3 gap-4 py-2.5 text-sm">
                    <dt className="text-muted-foreground">{f.label}</dt>
                    <dd className="col-span-2">{f.value}</dd>
                  </div>
                ))}
              </dl>
              {open.note && (
                <p className="mt-8 text-sm leading-relaxed">{open.note}</p>
              )}
              <p className="mt-10 text-right text-sm">
                {new Date().toLocaleDateString("ja-JP")}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
