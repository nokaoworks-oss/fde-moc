"use client";

import { useEffect, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Tile = {
  id: string;
  title: string;
  viz: "stat" | "bar" | "pie";
  objectLabel: string;
  value?: number;
  attrLabel?: string;
  data?: { key: string; count: number }[];
};

const COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

export function DashboardView() {
  const [title, setTitle] = useState("");
  const [tiles, setTiles] = useState<Tile[]>([]);

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => r.json())
      .then((d) => {
        setTitle(d.title);
        setTiles(d.tiles ?? []);
      });
  }, []);

  const stats = tiles.filter((t) => t.viz === "stat");
  const charts = tiles.filter((t) => t.viz !== "stat");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title || "ダッシュボード"}</h1>
        <p className="text-muted-foreground text-sm mt-1">
          ダッシュボードも定義（defs）駆動。タイルの追加・変更は定義編集のみで、集計は実データに追従します。
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((t) => (
          <Card key={t.id}>
            <CardContent className="py-4">
              <div className="text-xs text-muted-foreground">{t.title}</div>
              <div className="text-3xl font-semibold mt-1 tabular-nums">{t.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {charts.map((t) => (
          <Card key={t.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{t.title}</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                {t.viz === "bar" ? (
                  <BarChart data={t.data} margin={{ top: 8, right: 8, bottom: 8, left: -16 }}>
                    <XAxis
                      dataKey="key"
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      interval={0}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "var(--popover)",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="count" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                ) : (
                  <PieChart>
                    <Pie
                      data={t.data}
                      dataKey="count"
                      nameKey="key"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label={(p) => {
                        const d = p as unknown as { key: string; count: number };
                        return `${d.key}: ${d.count}`;
                      }}
                      labelLine={false}
                    >
                      {(t.data ?? []).map((_, i) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: "var(--popover)",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                )}
              </ResponsiveContainer>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
