"use client";

import { Download, ChevronDown } from "lucide-react";
import { Dropdown, DROPDOWN_ITEM } from "@/components/ui/pickers";

/**
 * 書き出しの導線（共通部品）。
 *
 * 対象（データセット / オントロジーの型 / 業務アプリ / 分析ボード）を渡すだけで、
 * CSV・Excel・Markdown になる。生成は `/api/export` が一手に引き受ける ――
 * 画面ごとに書き出しを書くと、形式が増えたときに直す場所が画面の数だけ増える。
 *
 * **形式を横に並べない。**「エクスポート」を押してから選ぶ ―― 形式が増えると
 * 見出しの脇が札で埋まるし、押すまで何が選べるか読む必要もない。
 *
 * 住所で指せる対象はリンク、画面の中にしか無い対象（分析ボードの下書き）は
 * フォーム送信になる。押したときの見え方は同じなので、画面側は区別しない。
 */

type Target =
  | { dataset: string }
  | { type: string }
  | { dashboard: string; params?: Record<string, string> }
  /** 分析ボード。保存前の下書きも書き出せるよう、分析そのものを送る。 */
  | { analysis: { paths: unknown[] }; pathId: string };

const FORMATS = [
  { key: "csv", label: "CSV" },
  { key: "xlsx", label: "Excel" },
  { key: "md", label: "Markdown" },
] as const;

function href(target: Target, format: string): string {
  const q = new URLSearchParams();
  if ("dataset" in target) q.set("dataset", target.dataset);
  else if ("type" in target) q.set("type", target.type);
  else if ("dashboard" in target) {
    q.set("dashboard", target.dashboard);
    for (const [k, v] of Object.entries(target.params ?? {})) q.set(`p_${k}`, v);
  }
  q.set("format", format);
  return `/api/export?${q.toString()}`;
}

export function ExportButtons({
  target,
  formats = ["csv", "xlsx", "md"],
  className,
}: {
  target: Target;
  formats?: readonly string[];
  className?: string;
}) {
  const shown = FORMATS.filter((f) => formats.includes(f.key));
  const post = "analysis" in target ? target : null;
  return (
    <Dropdown
      className={"inline-block " + (className ?? "")}
      panelClassName="right-0 w-36"
      summary={
        <span className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          <Download className="size-3.5" />
          エクスポート
          <ChevronDown className="size-3.5" />
        </span>
      }
    >
      {shown.map((f) =>
        post ? (
          // 画面が持っている分析をそのまま送る。保存済みの定義で出すと、
          // 下書きのまま探っている途中の表と中身が食い違う
          <form key={f.key} method="post" action="/api/export" className="contents">
            <input type="hidden" name="analysis" value={JSON.stringify(post.analysis)} />
            <input type="hidden" name="pathId" value={post.pathId} />
            <input type="hidden" name="format" value={f.key} />
            <button type="submit" className={DROPDOWN_ITEM}>
              {f.label}
            </button>
          </form>
        ) : (
          <a key={f.key} href={href(target, f.key)} className={DROPDOWN_ITEM}>
            {f.label}
          </a>
        ),
      )}
    </Dropdown>
  );
}
