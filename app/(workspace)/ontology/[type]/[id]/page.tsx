import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getObjectDetail } from "@/lib/ontology/detail";
import { cellText, originLabel, sourceLabel } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EnumEditor } from "@/components/enum-editor";
import { ActionBar } from "@/components/action-bar";
import { ActionAgent } from "@/components/action-agent";
import { FlowBar } from "@/components/flow-bar";
import { DocumentBar } from "@/components/document-bar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ObjectDetailPage({
  params,
}: {
  params: Promise<{ type: string; id: string }>;
}) {
  const { type, id } = await params;
  const d = await getObjectDetail(type, id);
  if (!d) {
    return (
      <div className="text-sm text-muted-foreground">
        オブジェクトが見つかりません。
        <Link href="/ontology" className="text-primary ml-2">
          一覧へ
        </Link>
      </div>
    );
  }

  const title = d.def.titleAttribute
    ? cellText(
        d.def.attributes.find((a) => a.name === d.def.titleAttribute),
        d.attrs[d.def.titleAttribute],
      )
    : d.id;

  return (
    <div className="max-w-4xl space-y-6">
      <Link
        href={`/ontology?type=${type}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {d.def.label} 一覧
      </Link>

      <div>
        <div className="text-xs text-muted-foreground">{d.def.label}</div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <div className="font-mono text-xs text-muted-foreground mt-1">{d.id}</div>
      </div>

      {d.actions.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">アクション</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <ActionBar
              type={type}
              id={id}
              actions={d.actions.map((a) => ({ id: a.id, label: a.label }))}
            />
            {d.flows.length > 0 && (
              <FlowBar
                type={type}
                id={id}
                flows={d.flows.map((f) => ({ id: f.id, label: f.label }))}
              />
            )}
            <ActionAgent type={type} id={id} />
          </CardContent>
        </Card>
      )}

      {d.documents.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">通知 / 帳票</CardTitle>
          </CardHeader>
          <CardContent>
            <DocumentBar documents={d.documents} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">属性</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="divide-y">
            {d.def.attributes.map((a) => (
              <div key={a.name} className="grid grid-cols-3 gap-4 py-2.5 text-sm">
                <dt className="text-muted-foreground flex items-center gap-1.5">
                  {a.label}
                  {a.origin !== "seed" && (
                    <Badge
                      variant="secondary"
                      className="text-[10px] px-1 py-0"
                      title={
                        sourceLabel(a.source)
                          ? `出所: ${sourceLabel(a.source)}${a.source?.text ? `（${a.source.text}）` : ""}`
                          : undefined
                      }
                    >
                      {originLabel(a.origin)}
                    </Badge>
                  )}
                </dt>
                <dd className="col-span-2">
                  {a.type === "enum" && a.options ? (
                    <EnumEditor
                      type={type}
                      id={id}
                      attrName={a.name}
                      options={a.options}
                      value={String(d.attrs[a.name] ?? "")}
                    />
                  ) : (
                    cellText(a, d.attrs[a.name])
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {(d.outgoing.length > 0 || d.incoming.length > 0) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">関連オブジェクト</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {d.outgoing.map((l) => (
              <Link
                key={`o-${l.to_type}-${l.to_id}`}
                href={`/ontology/${l.to_type}/${l.to_id}`}
                className="flex items-center gap-3 text-sm hover:text-primary"
              >
                <span className="text-muted-foreground w-24 shrink-0">{l.label}</span>
                <span>{l.title}</span>
              </Link>
            ))}
            {d.incoming.map((l) => (
              <Link
                key={`i-${l.from_type}-${l.from_id}`}
                href={`/ontology/${l.from_type}/${l.from_id}`}
                className="flex items-center gap-3 text-sm hover:text-primary"
              >
                <span className="text-muted-foreground w-24 shrink-0">
                  ← {l.label}
                </span>
                <span>{l.title}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
