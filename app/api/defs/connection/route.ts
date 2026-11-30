import { NextResponse } from "next/server";
import { z } from "zod";
import { connectionDef, type ConnectionDef } from "@/lib/ontology/schema";
import { writeConnectionDef, loadRegistry } from "@/lib/defs/loader";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ connection: connectionDef });

/**
 * ノーコードのコネクション追加・編集: 定義を defs/connections に保存する。
 * 同じ機械キーで保存すると上書き＝編集になる。
 */
export const POST = withValidation(body, async ({ connection }) => {
  const saved = await writeConnectionDef(await keepSecrets(connection));
  return NextResponse.json({ ok: true, id: saved.id });
});

/**
 * ヘッダー（認証情報）は画面に出していないので、画面から戻ってこない。
 * 送られてこなかったときは **保存済みの値をそのまま残す** ――
 * 空で上書きすると、編集ボタンを押しただけで認証が外れて同期が落ちる。
 *
 * 入れ替えたいときは画面でヘッダー名と値を入力する（そのときだけ差し替わる）。
 */
async function keepSecrets(next: ConnectionDef): Promise<ConnectionDef> {
  const before = (await loadRegistry()).connections.find((c) => c.id === next.id);
  if (!before) return next;
  return {
    ...next,
    source: {
      ...next.source,
      headers: next.source.headers.length ? next.source.headers : before.source.headers,
    },
    ...(next.outbound
      ? {
          outbound: {
            ...next.outbound,
            headers: next.outbound.headers.length
              ? next.outbound.headers
              : (before.outbound?.headers ?? []),
          },
        }
      : {}),
  };
}
