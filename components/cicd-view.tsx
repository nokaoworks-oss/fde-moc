"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CiView } from "@/components/ci-view";
import { BuildsView } from "@/components/builds-view";
import { IssueButton } from "@/components/issue-button";

/**
 * CI/CD。**検証とビルドを 1 つの画面にまとめる。**
 *
 * 分かれていたときは「ビルドが通ったか」と「中身が妥当か」を別々に見に行くことになり、
 * 片方だけ見て終わる。組み直して壊れていないかと、組み直した結果が正しいかは
 * 同じ場面で知りたいもの。
 *
 * ビルドの詳細（`/builds/<id>`）はそのまま残る ―― 一覧から辿る先なので、
 * ここに畳むと 1 画面が長くなりすぎる。
 */
export function CiCdView() {
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">CI / CD</h1>
        <IssueButton target="CI / CD" />
      </div>
      <Tabs defaultValue="verify">
        <TabsList>
          <TabsTrigger value="verify">検証</TabsTrigger>
          <TabsTrigger value="build">ビルド</TabsTrigger>
        </TabsList>
        <TabsContent value="verify" className="pt-4">
          <CiView />
        </TabsContent>
        <TabsContent value="build" className="pt-4">
          <BuildsView />
        </TabsContent>
      </Tabs>
    </div>
  );
}
