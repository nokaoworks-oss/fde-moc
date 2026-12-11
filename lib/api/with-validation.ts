import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { DuplicateKeyError, EditLockedError, StaleWriteError } from "@/lib/datasets/store";
import { NotAuthenticatedError, NotEntitledError, isAuthConfigured, requireSession } from "@/lib/auth/session";
import { capabilityFor } from "@/lib/accounts/api-gate";
import { currentAccess } from "@/lib/accounts/context";
import { canOpen } from "@/lib/accounts/scope";

/**
 * 書き込みが業務ルールで止まったときの応答。
 *
 * 締め・主キー重複・後勝ちはどれも「入力が悪いのではなく、その操作が今は成立しない」
 * ので 409（衝突）で返す。判定はストア側の 1 か所で行い、ここはそれを HTTP に
 * 写すだけ ―― ルートごとに条件を書くと、経路が増えたときに付け忘れる。
 */
/**
 * 認可で止まったものを HTTP に写す。該当しなければ null。
 *
 * 401 と 403 を分けるのは、画面が「ログインして」と「プランを上げて」を別の案内に
 * する必要があるため。ひとまとめにすると、料金を払えば解決する人がログインを試し続ける。
 */
function authResponse(e: unknown): NextResponse | null {
  if (e instanceof NotAuthenticatedError)
    return NextResponse.json({ error: e.message, login: true }, { status: 401 });
  if (e instanceof NotEntitledError)
    return NextResponse.json({ error: e.message, plan: true }, { status: 403 });
  return null;
}

export function errorResponse(e: unknown): NextResponse {
  const auth = authResponse(e);
  if (auth) return auth;
  // Zod の生エラーは JSON の塊で、内部スキーマの形をそのまま外に見せてしまう。
  // 人にも読めないので、どこが悪いかだけ返す
  if (e instanceof ZodError) {
    const first = e.issues[0];
    const where = first?.path.join(".") || "入力";
    return NextResponse.json(
      { error: `定義の形が正しくありません（${where}）` },
      { status: 422 },
    );
  }
  if (e instanceof EditLockedError)
    return NextResponse.json({ error: e.message, locked: true }, { status: 409 });
  if (e instanceof DuplicateKeyError)
    return NextResponse.json({ error: e.message }, { status: 409 });
  // 読んだあとに先を越された。画面は読み直しを促す（黙って上書きさせない）
  if (e instanceof StaleWriteError)
    return NextResponse.json({ error: e.message, stale: true }, { status: 409 });
  return NextResponse.json(
    { error: e instanceof Error ? e.message : "処理に失敗しました" },
    { status: 422 },
  );
}

/**
 * 入口で 1 回だけ「入ってよい人か」を確かめる。
 *
 * 認可の関門はデータの置き場所を決める瞬間（lib/tenants/context.ts）にもあるが、
 * **例外は途中の catch に飲まれる**。実際、定義を読む処理は
 * `try { await defsDir() ... } catch { 空を返す }` の形が多く、
 * 未ログインなのに 200 と「空」や「ok」を返す経路が残っていた
 * （削除 API が未ログインで ok を返していた）。
 *
 * 例外が届くことに頼らず、ハンドラを呼ぶ前に確かめる。奥の関門は残す（二重の守り）。
 * 入力検証より **先**に置くのも意図的 ―― 後に置くと、未ログインの相手に
 * 「その項目は配列であるべき」といった検証スキーマを教えてしまう。
 */
async function denyIfNotAllowed(): Promise<NextResponse | null> {
  if (!isAuthConfigured()) return null;
  try {
    await requireSession();
    return null;
  } catch (e) {
    return authResponse(e) ?? errorResponse(e);
  }
}


/**
 * その人の役割でこの経路に入れるかを確かめる。
 *
 * ログイン済みかどうか（`denyIfNotAllowed`）の **次**に置く。順序が逆だと、
 * 未ログインの相手に「権限が足りない」と返してしまい、ログインすれば足りるのか
 * 足りないのかが分からない。
 *
 * 対応表（`lib/accounts/api-gate.ts`）に無い経路は通さない。足し忘れは
 * 「一般ユーザーが使えない」として現れる ―― 通す側に倒すと静かな穴になる。
 */
async function denyIfNotPermitted(req: Request): Promise<NextResponse | null> {
  // 単体インストールには役割が無い（この端末の持ち主が全部できる）
  if (!isAuthConfigured()) return null;
  const cap = capabilityFor(new URL(req.url).pathname, req.method);
  if (cap === "any") return null;
  // 役割だけでなく、所属・個人への付与も見る（管理者は素通し）
  const access = await currentAccess();
  if (cap && canOpen(access, cap)) return null;
  // **「管理者になれ」と言わないこと。** ほとんどの画面は付与で開くので、
  // 管理者の話にすると、利用者も管理者も直し方を取り違える
  return NextResponse.json(
    {
      error: `この操作（${cap ?? "不明"}）は、あなたに配られていません。アクセス管理で所属か本人に配ってもらってください。`,
      plan: true,
    },
    { status: 403 },
  );
}

/**
 * 別のサイトに置かれた仕掛けから、その人の cookie 付きで叩かれていないかを確かめる（CSRF）。
 *
 * 認証は親ドメインで共有する Supabase の cookie（docs/depsmind/index.md）なので、
 * 同じサイトの別のサブドメイン（要件マップ・LINE 窓口など）に書き込める相手がいると、
 * そこからの POST に cookie が付く。`Sec-Fetch-Site` はブラウザが自分で付ける値で
 * 中身から偽れないので、これを見る ―― `same-site`（兄弟のサブドメイン）では通さず、
 * `same-origin` だけ通す。
 *
 * ヘッダが無いときは通す。付けないのはブラウザ以外（curl・別サービスからの呼び出し）で、
 * そこには cookie が無いので CSRF にならない。Origin と自分の URL を比べる作りには
 * **しない** ―― トンネルの内側ではリクエストの URL が公開のホスト名と違い、
 * 正しい呼び出しを弾く。
 */
function denyIfCrossSite(req: Request): NextResponse | null {
  if (req.method === "GET" || req.method === "HEAD") return null;
  const site = req.headers.get("sec-fetch-site");
  if (!site || site === "same-origin" || site === "none") return null;
  return NextResponse.json({ error: "別のサイトからの操作は受け付けません" }, { status: 403 });
}

export function withValidation<T>(
  schema: z.ZodType<T>,
  handler: (data: T, req: Request) => Promise<NextResponse>,
) {
  return async (req: Request) => {
    const denied = await denyIfNotAllowed();
    if (denied) return denied;
    const forbidden = await denyIfNotPermitted(req);
    if (forbidden) return forbidden;
    const cross = denyIfCrossSite(req);
    if (cross) return cross;
    // JSON だと名乗らせる。別サイトのフォームから出せるのは text/plain などに限られるので、
    // ここを必須にするだけで、ブラウザが Sec-Fetch-Site を付けない場合の抜け道も塞がる。
    if (!(req.headers.get("content-type") ?? "").includes("application/json"))
      return NextResponse.json({ error: "Content-Type: application/json が必要です" }, { status: 415 });
    let parsed: ReturnType<typeof schema.safeParse>;
    try {
      parsed = schema.safeParse(await req.json().catch(() => null));
    } catch (e) {
      // 検証そのものが落ちることがある。入れ子が深い JSON を渡されると
      // Zod の再帰がスタックを使い切る（実測で深さ 2,000〜3,000 で RangeError）。
      // 「入力が悪い」として 400 で返す ―― 500 にすると、送った側は
      // 自分の入力が原因だと分からず、サーバの不調を疑って待ってしまう。
      if (e instanceof RangeError)
        return NextResponse.json(
          { error: "入力が大きすぎるか、入れ子が深すぎます" },
          { status: 400 },
        );
      throw e;
    }
    if (!parsed.success)
      return NextResponse.json({ error: "invalid input" }, { status: 400 });
    try {
      return await handler(parsed.data, req);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/**
 * 入力を取らない経路（GET など）を包む。
 *
 * 認可の関門はデータの置き場所を決める瞬間（lib/tenants/context.ts）にあり、
 * そこから例外が飛ぶ。**包まないと Next がそれを 500 にする** ―― データは漏れないが、
 * 画面は「サーバが壊れた」と「ログインが切れた」を区別できず、案内が出せない。
 *
 * 認可以外は 500 のまま返す。errorResponse の既定（422＝入力が悪い）に倒さないのは、
 * ここには入力が無いため。入力が無いのに「入力が悪い」と言うと、原因を探す先を誤らせる。
 */
export function withRoute<A extends unknown[]>(
  handler: (...args: A) => Promise<NextResponse>,
): (...args: A) => Promise<NextResponse> {
  return async (...args: A) => {
    const denied = await denyIfNotAllowed();
    if (denied) return denied;
    // 入力を取らない経路でも DELETE は状態を変える（バックアップ削除・定義削除）。
    // Request が渡ってくる形なら同じ関門を通す。
    if (args[0] instanceof Request) {
      const forbidden = await denyIfNotPermitted(args[0]);
      if (forbidden) return forbidden;
      const cross = denyIfCrossSite(args[0]);
      if (cross) return cross;
    }
    try {
      return await handler(...args);
    } catch (e) {
      const auth = authResponse(e);
      if (auth) return auth;
      console.error("[route]", e);
      return NextResponse.json({ error: "処理に失敗しました" }, { status: 500 });
    }
  };
}
