"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Search, LayoutGrid, LayoutDashboard, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export type AppSummary = {
  id: string;
  title: string;
  group: string;
  description: string;
  tiles: number;
};

type Workshop = {
  name: string;
  entry: string;
  screens: AppSummary[];
  description: string;
};

function toWorkshops(apps: AppSummary[]): Workshop[] {
  const out: Workshop[] = [];
  for (const a of apps) {
    const name = a.group || a.title;
    const found = a.group ? out.find((w) => w.name === name) : undefined;
    if (found) {
      found.screens.push(a);
      if (!found.description && a.description) found.description = a.description;
      continue;
    }
    out.push({ name, entry: a.id, screens: [a], description: a.description });
  }
  return out;
}

const NEW_APP_HREF = "/dashboard?new=1";
const NEW_APP_CLASS =
  "inline-flex h-8 shrink-0 items-center gap-1 rounded-md border px-2.5 text-sm text-primary hover:bg-accent";

export function WorkshopPicker() {
  const [apps, setApps] = useState<AppSummary[] | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    fetch("/api/dashboard/apps")
      .then((r) => r.json())
      .then((d) => setApps(d.apps ?? []))
      .catch(() => setApps([]));
  }, []);

  const workshops = useMemo(() => {
    const all = toWorkshops(apps ?? []);
    const t = q.trim().toLowerCase();
    if (!t) return all;
    return all.filter((w) =>
      [w.name, w.description, ...w.screens.map((s) => s.title)].some((x) =>
        x.toLowerCase().includes(t),
      ),
    );
  }, [apps, q]);

  if (!apps)
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        読み込んでいます
      </div>
    );

  if (apps.length === 0)
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          <LayoutGrid className="size-8 mx-auto mb-3 opacity-40" />
          業務アプリがまだありません。
          <div className="mt-4">
            <Link href={NEW_APP_HREF} className={NEW_APP_CLASS}>
              <Plus className="size-3.5" /> 新しいアプリを作成
            </Link>
          </div>
        </CardContent>
      </Card>
    );

  const total = toWorkshops(apps).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="アプリ・画面を探す"
            className="h-8 pl-8 text-sm"
          />
        </div>
        <span className="text-xs text-muted-foreground">
          {q.trim() ? `${workshops.length} / ${total} 件` : `${total} 件`}
        </span>
        <Link href={NEW_APP_HREF} className={NEW_APP_CLASS}>
          <Plus className="size-3.5" /> 新しいアプリを作成
        </Link>
      </div>

      {workshops.length === 0 && (
        <p className="text-sm text-muted-foreground">
          「{q}」に当てはまるアプリはありません。
        </p>
      )}

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {workshops.map((w) => (
          <li key={w.entry}>
            {}
            <Link
              href={`/dashboard?id=${encodeURIComponent(w.entry)}`}
              className="flex h-full flex-col gap-2 rounded-lg border p-4 transition-colors hover:border-primary/50 hover:bg-accent/40"
            >
              <div className="flex items-start gap-2">
                <LayoutDashboard className="mt-0.5 size-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{w.name}</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {w.screens.length} 画面
                  </p>
                </div>
              </div>
              {w.description && (
                <p className="line-clamp-2 text-xs text-muted-foreground">{w.description}</p>
              )}
              {}
              {w.screens.length > 1 && (
                <p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {w.screens.map((s) => s.title).join("・")}
                </p>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
