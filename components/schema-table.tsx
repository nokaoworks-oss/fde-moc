"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ObjectDef } from "@/lib/ontology/schema";
import type { ListQuery } from "@/lib/ontology/list-query";
import { ColumnMenu } from "@/components/column-menu";
import { cellText } from "@/lib/format";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Row = { id: string; attrs: Record<string, unknown> };

/** 枠の高さの下限。残りの画面が狭くても、数行は見えるように。 */
const MIN_HEIGHT = 240;

/**
 * いちばん近い、**実際に**縦にスクロールしている祖先（無ければ画面そのもの）。
 * `overflow: auto` と書いてあっても、高さに上限が無く中身に合わせて伸びているなら
 * スクロールしていない（この画面の `main` がそう）。その高さで測ると、枠が画面より大きくなる。
 */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/** 縦にスクロールしても見出しを残す（どの列か分からなくなるので）。 */
const HEAD = "sticky top-0 z-10 bg-background";

/**
 * スキーマ駆動テーブル: 列は ObjectDef.attributes から自動生成。
 * 定義に属性を足せば（＝AIが確定すれば）列が自動で増える＝逆順の追従を体現。
 */
export function SchemaTable({
  objDef,
  rows,
  query,
}: {
  objDef: ObjectDef;
  rows: Row[];
  /** 並び替え・絞り込み・統計値の指定（URL から読んだもの）。項目名のメニューが使う。 */
  query: ListQuery;
}) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [maxH, setMaxH] = useState<number | undefined>(undefined);

  // **枠の下端が、最初から画面に入る高さにする。** 横スクロールバーは枠の下端にあるので、
  // 枠が画面からはみ出していると、列が溢れていてもバーが見えない
  // （1440×900 で枠の下端が y=1244 になり、「横スクロールが無い」と見えた）。
  // 上にある図の高さなどで枠の位置が変わるので、固定の vh ではなく位置から測る。
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const sp = scrollParent(el);
      const view = sp ? sp.clientHeight : window.innerHeight;
      // 先頭までスクロールした状態での、枠の上端の位置
      const top = sp
        ? el.getBoundingClientRect().top - sp.getBoundingClientRect().top + sp.scrollTop
        : el.getBoundingClientRect().top + window.scrollY;
      setMaxH(Math.max(MIN_HEIGHT, view - top - 16));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [rows.length]);

  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center">
        {query.filters.length > 0
          ? "絞り込みに当てはまる行がありません。上の絞り込みを外すと、もとの一覧に戻ります。"
          : "データがありません。右上の「取込を実行」を押してください。"}
      </p>
    );
  }
  return (
    // 表の高さに上限が無いと、横スクロールは表の一番下（50 行ぶん下）に出て、列が
    // 溢れていることにも気づけない。上限を付けて縦横ともこの枠でスクロールさせ、
    // 見出しは縦に動いても残す。上限の決め方は上の useLayoutEffect。
    <div
      ref={box}
      className="rounded-lg border overflow-auto max-h-[70vh]"
      style={maxH ? { maxHeight: maxH } : undefined}
    >
      <Table containerClassName="overflow-visible">
        <TableHeader>
          <TableRow>
            <TableHead className={`w-24 text-muted-foreground ${HEAD}`}>ID</TableHead>
            {objDef.attributes.map((a) => (
              <TableHead key={a.name} className={HEAD}>
                <span className="inline-flex items-center gap-1.5">
                  <ColumnMenu type={objDef.type} attr={a} query={query} />
                  {a.pii && <span className="text-[10px] text-muted-foreground">●</span>}
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow
              key={r.id}
              className="cursor-pointer"
              onClick={() => router.push(`/ontology/${objDef.type}/${r.id}`)}
            >
              <TableCell className="font-mono text-xs text-muted-foreground">
                {r.id}
              </TableCell>
              {objDef.attributes.map((a) => (
                <TableCell key={a.name}>{cellText(a, r.attrs[a.name])}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
