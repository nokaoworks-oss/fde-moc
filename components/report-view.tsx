"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataWarnings } from "@/components/data-warnings";
import { PrintSettings } from "@/components/print-settings";
import { ExportButtons } from "@/components/export-buttons";
import type { TileViz } from "@/lib/ontology/schema";

/**
 * 業務アプリを「帳票」として出力する汎用ビュー（配布・提出する紙に共通）。
 * 画面のダッシュボードと違い、印刷・PDF 保存を前提にした版面で組む:
 *   - 罫線つきの表、数値は右寄せ桁区切り、集計指定があれば合計行を出す
 *   - グラフは印刷に向かないので内訳表に置き換える（紙で読める形にする）
 * 業務固有の語は持たないので、どの業務アプリでもそのまま帳票にできる。
 */

type Tile = {
  id: string;
  title: string;
  viz: TileViz;
  width?: "half" | "full";
  value?: number;
  measureLabel?: string;
  attrLabel?: string;
  data?: { key: string; count: number }[];
  cols?: { name: string; label: string; type?: string }[];
  rows?: Record<string, unknown>[];
  total?: number;
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x.toLocaleString() : String(v ?? "");
};

export function ReportView({
  title,
  subtitle,
  tiles,
  printedAt,
  organization,
  note,
  dashboardId,
  params,
}: {
  title: string;
  subtitle?: string;
  tiles: Tile[];
  printedAt: string;
  /** 発行元（組織名）。帳票は「どの組織のものか」が分からないと成立しない。 */
  organization?: string;
  note?: string;
  /** 書き出し導線に使う（同じ内容を CSV/Excel/Markdown でも出せるように）。 */
  dashboardId?: string;
  params?: Record<string, string>;
}) {
  const stats = tiles.filter((t) => t.viz === "stat");
  const rest = tiles.filter((t) => t.viz !== "stat" && t.viz !== "form" && t.viz !== "field");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 print:hidden">
        <Button size="sm" onClick={() => window.print()}>
          <Printer className="size-4" /> 印刷 / PDF保存
        </Button>
        <PrintSettings organization={organization ?? ""} />
        {dashboardId && (
          <ExportButtons target={{ dashboard: dashboardId, params: params }} className="ml-1" />
        )}
        <span className="text-xs text-muted-foreground">
          印刷ダイアログで「PDFとして保存」を選ぶとPDFになります
        </span>
      </div>

      {/* 古い数字のまま配ってしまうのが最悪なので、印刷面にも残す（print:hidden にしない） */}
      <div className="mb-3 empty:mb-0">
        <DataWarnings />
      </div>

      <div id="print-doc" className="rounded-lg border bg-white p-8 text-black">
        <div className="border-b-2 border-black pb-2 mb-5">
          {organization && <div className="text-sm font-medium">{organization}</div>}
          <h1 className="text-xl font-bold tracking-wide">{title}</h1>
          {subtitle && <div className="text-sm mt-0.5">{subtitle}</div>}
          <div className="text-[11px] mt-1">出力日: {printedAt}</div>
        </div>

        {stats.length > 0 && (
          <table className="w-full mb-6 text-sm border-collapse">
            <tbody>
              {stats.map((t) => (
                <tr key={t.id} className="border-b border-gray-300">
                  <th className="text-left font-normal py-1.5 pr-4 w-2/3">{t.title}</th>
                  <td className="text-right py-1.5 tabular-nums font-medium">{n(t.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {rest.map((t) => (
          <section key={t.id} className="mb-6 break-inside-avoid">
            <h2 className="text-sm font-bold border-l-4 border-black pl-2 mb-2">{t.title}</h2>

            {t.viz === "table" ? (
              <table className="w-full text-[11px] border-collapse">
                <thead className="table-header-group">
                  <tr className="bg-gray-100">
                    {(t.cols ?? []).map((c) => (
                      <th
                        key={c.name}
                        className={
                          "border border-gray-400 px-1.5 py-1 font-medium " +
                          (c.type === "number" ? "text-right" : "text-left")
                        }
                      >
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(t.rows ?? []).map((r, i) => (
                    <tr key={i}>
                      {(t.cols ?? []).map((c) => (
                        <td
                          key={c.name}
                          className={
                            "border border-gray-400 px-1.5 py-1 " +
                            (c.type === "number" ? "text-right tabular-nums" : "")
                          }
                        >
                          {c.type === "number" ? n(r[c.name]) : String(r[c.name] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {t.total !== undefined && (
                    <tr className="bg-gray-100 font-bold">
                      <td className="border border-gray-400 px-1.5 py-1" colSpan={(t.cols ?? []).length - 1}>
                        合計
                      </td>
                      <td className="border border-gray-400 px-1.5 py-1 text-right tabular-nums">{n(t.total)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              // グラフは印刷に向かないので内訳表にする
              <table className="w-full text-[11px] border-collapse max-w-md">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-gray-400 px-1.5 py-1 text-left font-medium">{t.attrLabel || "区分"}</th>
                    <th className="border border-gray-400 px-1.5 py-1 text-right font-medium">{t.measureLabel || "件数"}</th>
                  </tr>
                </thead>
                <tbody>
                  {(t.data ?? []).map((d) => (
                    <tr key={d.key}>
                      <td className="border border-gray-400 px-1.5 py-1">{d.key}</td>
                      <td className="border border-gray-400 px-1.5 py-1 text-right tabular-nums">{n(d.count)}</td>
                    </tr>
                  ))}
                  <tr className="bg-gray-100 font-bold">
                    <td className="border border-gray-400 px-1.5 py-1">合計</td>
                    <td className="border border-gray-400 px-1.5 py-1 text-right tabular-nums">
                      {n((t.data ?? []).reduce((a, d) => a + Number(d.count || 0), 0))}
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </section>
        ))}
        {note && <div className="text-[11px] mt-6 pt-2 border-t border-gray-300">{note}</div>}
      </div>
    </div>
  );
}
