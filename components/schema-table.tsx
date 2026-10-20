"use client";

import { useRouter } from "next/navigation";
import type { ObjectDef } from "@/lib/ontology/schema";
import { cellText, originLabel, sourceLabel } from "@/lib/format";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

type Row = { id: string; attrs: Record<string, unknown> };

/**
 * スキーマ駆動テーブル: 列は ObjectDef.attributes から自動生成。
 * 定義に属性を足せば（＝AIが確定すれば）列が自動で増える＝逆順の追従を体現。
 */
export function SchemaTable({
  objDef,
  rows,
}: {
  objDef: ObjectDef;
  rows: Row[];
}) {
  const router = useRouter();
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center">
        データがありません。右上の「取込を実行」を押してください。
      </p>
    );
  }
  return (
    <div className="rounded-lg border overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24 text-muted-foreground">ID</TableHead>
            {objDef.attributes.map((a) => (
              <TableHead key={a.name}>
                <span className="inline-flex items-center gap-1.5">
                  {a.label}
                  {a.origin !== "seed" && (
                    <Badge
                      variant="secondary"
                      className="text-[10px] px-1 py-0"
                      // 出所は記録してあるので、どのヒアリングのどの発言から来たかを見せる
                      title={
                        sourceLabel(a.source)
                          ? `出所: ${sourceLabel(a.source)}${a.source?.text ? `（${a.source.text}）` : ""}`
                          : undefined
                      }
                    >
                      {originLabel(a.origin)}
                    </Badge>
                  )}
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
