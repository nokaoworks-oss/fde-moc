"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CiView } from "@/components/ci-view";
import { BuildsView } from "@/components/builds-view";
import { IssueButton } from "@/components/issue-button";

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
