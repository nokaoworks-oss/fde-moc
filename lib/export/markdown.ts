import type { ExportDoc } from "@/lib/export/types";
import { cell } from "@/lib/export/types";

/**
 * Markdown 生成（純関数）。
 *
 * テキストなので Git に置けば差分が読める ―― 月次の数字がどう動いたかを
 * 行単位で追えるのは、監査証跡としても引き継ぎ資料としても効く。
 * AI に読ませる用途や、他ツールへの貼り付けにも使える。
 */

const num = (v: unknown) => {
  const n = Number(cell(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** セル内の | と改行は表を壊すので逃がす。 */
const esc = (v: unknown) => cell(v).replace(/\|/g, "\|").replace(/\r?\n/g, " ");

/** 数値列は右寄せにする（金額が読みやすい）。 */
const align = (type?: string) => (type === "number" ? "---:" : ":---");

export function docToMarkdown(doc: ExportDoc, printedAt?: string): string {
  const out: string[] = [`# ${doc.title}`, ""];
  if (doc.subtitle) out.push(doc.subtitle, "");
  if (printedAt) out.push(`出力日: ${printedAt}`, "");

  for (const t of doc.tables) {
    out.push(`## ${t.name}`, "");
    if (t.rows.length === 0) {
      out.push("（データなし）", "");
      continue;
    }
    out.push(`| ${t.columns.map((c) => esc(c.label)).join(" | ")} |`);
    out.push(`| ${t.columns.map((c) => align(c.type)).join(" | ")} |`);
    for (const r of t.rows)
      out.push(
        `| ${t.columns
          .map((c) => {
            const n = c.type === "number" ? num(r[c.name]) : null;
            return n === null ? esc(r[c.name]) : n.toLocaleString();
          })
          .join(" | ")} |`,
      );
    if (t.total) {
      const cells = t.columns.map((c, i) =>
        c.name === t.total!.column ? `**${t.total!.value.toLocaleString()}**` : i === 0 ? "**合計**" : "",
      );
      out.push(`| ${cells.join(" | ")} |`);
    }
    out.push("");
  }
  return out.join("\n");
}
