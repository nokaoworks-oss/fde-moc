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
 *
 * ただし **宛先（オリジン）が変わったら引き継がない**。以前は URL だけを
 * `https://attacker.example` に書き換えて保存すれば、保存済みの API キーが
 * そのまま相手のホストへ送られた。宛先が変わったら入れ直してもらう。
 */
async function keepSecrets(next: ConnectionDef): Promise<ConnectionDef> {
  const before = (await loadRegistry()).connections.find((c) => c.id === next.id);
  if (!before) return next;
  // 値が空のヘッダーは「送られてこなかった」と同じに扱う（画面には名前だけ出している）
  const given = (hs: { key: string; value: string }[]) => hs.filter((h) => h.value !== "");
  const inherit = (
    nextUrl: string,
    beforeUrl: string | undefined,
    nextHeaders: { key: string; value: string }[],
    beforeHeaders: { key: string; value: string }[],
  ) => {
    const mine = given(nextHeaders);
    if (mine.length) return mine;
    return sameOrigin(nextUrl, beforeUrl) ? beforeHeaders : [];
  };
  // ファイル連携にはヘッダが無いので、引き継ぐものもない。
  // 受信が無い接続（送信だけ）も同じで、引き継ぐ元がない。
  return {
    ...next,
    ...(next.source?.kind === "rest"
      ? {
          source: {
            ...next.source,
            headers: inherit(
              next.source.url,
              before.source?.kind === "rest" ? before.source.url : undefined,
              next.source.headers,
              before.source?.kind === "rest" ? before.source.headers : [],
            ),
          },
        }
      : {}),
    ...(next.outbound
      ? {
          outbound:
            next.outbound.kind === "rest"
              ? {
                  ...next.outbound,
                  headers: inherit(
                    next.outbound.url,
                    before.outbound?.kind === "rest" ? before.outbound.url : undefined,
                    next.outbound.headers,
                    before.outbound?.kind === "rest" ? before.outbound.headers : [],
                  ),
                }
              : next.outbound,
        }
      : {}),
  };
}

function sameOrigin(a: string, b: string | undefined): boolean {
  if (!b) return false;
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
