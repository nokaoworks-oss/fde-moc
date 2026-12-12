import { createHash } from "crypto";
import { isValidTenantId } from "@/lib/tenants/id";

/**
 * 利用者のセッション解決（server 専用）。
 *
 * この基盤は要件マップ側（DepsMind）と 1 つのアカウントで束ねる。ログイン・課金・
 * プランは向こうが持っているので、**こちらは認証基盤を持たない**。持つと
 * 「同じ人が 2 回ログインする」「プランが 2 か所にある」という一番避けたい形になる。
 *
 * 検証は自前で JWT を開かず、発行元（Supabase）に問い合わせる。
 * 署名検証を手書きすると alg 混同・exp 未確認・鍵の取り違えのどれかを必ず踏むが、
 * 「発行元に聞く」なら踏みようがない。往復のコストは短いキャッシュで消す。
 *
 * 重要な設計: 認証を切るフラグは **作らない**。
 * 「Supabase の設定があるか」だけで判定する ―― 設定があれば必ず検証する。
 * フラグで無効化できるようにすると、本番でそれが立っていた事故が必ず起きる
 * （DepsMind 側の DISABLE_PLAN_LIMITS が抱えているのと同じ危険）。
 * 設定が無い場合は認証そのものが存在しない単体インストールとして動く。
 */

export type Session = {
  userId: string;
  email: string;
  displayName: string;
  plan: string;
  /** 作業空間（データ・定義の分離単位）。座席を束ねるので利用者 id とは別。 */
  tenantId: string;
  /**
   * IdP（Entra ID・Google Workspace など）から届いた所属グループ。
   *
   * **`null` は「届いていない」**（SSO を設定していない）。空配列とは意味が違う ――
   * 空配列は「どの部署にも属していない」なので、所属を外す側に効く。
   * 未設定を空と同じに扱うと、SSO を入れる前から全員の所属が剥がれる。
   */
  idpGroups: string[] | null;
};

/**
 * 認可で止まったことを表す共通の親。
 *
 * 呼び出し側には「握りつぶしてよい失敗」と「握りつぶしてはいけない失敗」がある。
 * 定義が読めないのは前者（検証の NG として報告してよい）、入る資格が無いのは後者。
 * 後者を NG として報告すると「定義が壊れている」と読まれ、原因を探す先を誤らせる。
 * 親を 1 つにしてあるので、catch 側は `isAccessError` 1 つで見分けられる。
 */
export abstract class AccessError extends Error {}

export class NotAuthenticatedError extends AccessError {
  constructor(message = "ログインが必要です") {
    super(message);
    this.name = "NotAuthenticatedError";
  }
}

export class NotEntitledError extends AccessError {
  constructor(message: string) {
    super(message);
    this.name = "NotEntitledError";
  }
}

/** 認可で止まったものか。catch の先頭で投げ直す判断に使う。 */
export function isAccessError(e: unknown): e is AccessError {
  return e instanceof AccessError;
}

const url = () => process.env.SUPABASE_URL?.replace(/\/+$/, "") ?? "";
const anonKey = () => process.env.SUPABASE_ANON_KEY ?? "";

/** 認証を伴う運用かどうか。設定が無ければ単体インストール（認証なし）。 */
export function isAuthConfigured(): boolean {
  return url() !== "" && anonKey() !== "";
}

/**
 * この基盤を使えるプラン。認証運用では **必ず明示する**。
 * 未設定なら誰も入れない（開いたまま公開されるより、入れないほうがましなので）。
 */
function allowedPlans(): string[] {
  return (process.env.FDEMOC_ALLOWED_PLANS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

type Cached = { until: number; session: Session };
const g = globalThis as unknown as { __fdemocSessions?: Map<string, Cached> };
const cache = () => (g.__fdemocSessions ??= new Map());

/** 失効を最大このミリ秒だけ引きずる。短くすると往復が増え、長くすると解約が効くのが遅れる。 */
const CACHE_MS = 60_000;

/**
 * 発行元への問い合わせを打ち切るまで。
 * 打ち切らないと、向こうが応答しないときに全リクエストがそこで詰まる
 * （こちらは無事なのに、全員が待たされて落ちているように見える）。
 */
const FETCH_MS = 5_000;

/**
 * 期限切れを捨てる。トークンは更新のたびに変わるので、放っておくと
 * 見たトークンの数だけ際限なく溜まる（動き続けるほど太る）。
 */
function sweep(): void {
  const now = Date.now();
  for (const [k, v] of cache()) if (v.until <= now) cache().delete(k);
}

/**
 * リクエストからアクセストークンを取り出す。
 *
 * 同じ親ドメインに置く前提なので、Supabase が発行した cookie をそのまま読む
 * （長いトークンは `...auth-token.0`, `.1` と分割されるので連結する）。
 * サーバ間・SDK からの呼び出し用に Authorization ヘッダも受ける。
 */
async function tokenFromRequest(): Promise<string | null> {
  const { cookies, headers } = await import("next/headers");
  const auth = (await headers()).get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth);
  if (bearer) return bearer[1].trim();

  // 分割されたチャンクは **数値で**並べる。文字列順にすると
  // ".10" が ".2" より前に来て、トークンが繋ぎ違う（10 個を超えたときだけ壊れる）
  const chunkNo = (name: string) => {
    const m = /\.(\d+)$/.exec(name);
    return m ? Number(m[1]) : -1;
  };
  const parts = (await cookies())
    .getAll()
    .filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => chunkNo(a.name) - chunkNo(b.name))
    .map((c) => c.value);
  if (parts.length === 0) return null;

  let raw = parts.join("");
  if (raw.startsWith("base64-")) {
    try {
      raw = Buffer.from(raw.slice("base64-".length), "base64").toString("utf8");
    } catch {
      return null;
    }
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && "access_token" in parsed) {
      const t = (parsed as { access_token: unknown }).access_token;
      return typeof t === "string" && t !== "" ? t : null;
    }
  } catch {
    // cookie が JSON でない形（素のトークン）で入っている場合はそのまま使う
    return raw.includes(".") ? raw : null;
  }
  return null;
}

type AuthUser = { id: string; email: string; idpGroups: string[] | null };
type Profile = { plan?: unknown; tenant_id?: unknown; display_name?: unknown };

/**
 * IdP のグループを取り出す。**`app_metadata` しか見ない。**
 *
 * Supabase の SAML は、IdP の属性を既定で `user_metadata` に書く。
 * そして `user_metadata` は **本人が `updateUser` で書き換えられる**。
 * あちらを読むと、利用者が自分の部署を名乗って所属を得られる
 * ―― 入ってよいかを判定するものを、入る側が書き換えられてはいけない。
 * 発行元（要件マップ側）が検証して `app_metadata.groups` に写す前提にする。
 *
 * 配列でないものは「届いていない」（`null`）とする。空配列に倒すと、
 * 設定を書き損じただけで全員の所属が剥がれる。
 */
function idpGroupsOf(body: unknown): string[] | null {
  if (!body || typeof body !== "object" || !("app_metadata" in body)) return null;
  const meta = (body as { app_metadata: unknown }).app_metadata;
  if (!meta || typeof meta !== "object" || !("groups" in meta)) return null;
  const raw = (meta as { groups: unknown }).groups;
  if (!Array.isArray(raw)) return null;
  return raw.filter((x): x is string => typeof x === "string");
}

/** 発行元にトークンを渡して本人を確かめる。ここが唯一の検証点。 */
async function verify(token: string): Promise<AuthUser | null> {
  const res = await fetch(`${url()}/auth/v1/user`, {
    headers: { apikey: anonKey(), authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_MS),
  });
  if (!res.ok) return null;
  const body: unknown = await res.json();
  if (!body || typeof body !== "object" || !("id" in body)) return null;
  const id = (body as { id: unknown }).id;
  if (typeof id !== "string" || id === "") return null;
  const email = (body as { email?: unknown }).email;
  return {
    id,
    email: typeof email === "string" ? email : "",
    idpGroups: idpGroupsOf(body),
  };
}

/**
 * プロフィール（プラン・所属作業空間）を本人のトークンで読む。
 * 行レベルの権限は発行元側にあるので、特権キーはこちらに置かない
 * ―― 置けば、その鍵が漏れた瞬間に全利用者のデータが読める。
 */
async function profileOf(userId: string, token: string): Promise<Profile> {
  const res = await fetch(
    `${url()}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=*&limit=1`,
    {
      headers: { apikey: anonKey(), authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_MS),
    },
  );
  if (!res.ok) return {};
  const rows: unknown = await res.json();
  return Array.isArray(rows) && rows.length && typeof rows[0] === "object" && rows[0]
    ? (rows[0] as Profile)
    : {};
}

/**
 * いまのセッション。認証運用でなければ null（単体インストール）。
 * 認証運用でトークンが無い・失効している場合も null を返す ―― 判断は呼び出し側。
 */
export async function currentSession(): Promise<Session | null> {
  if (!isAuthConfigured()) return null;

  let token: string | null;
  try {
    token = await tokenFromRequest();
  } catch {
    return null; // リクエストスコープ外（テスト・ビルド時・バッチ）
  }
  if (!token) return null;

  const key = createHash("sha256").update(token).digest("hex");
  const hit = cache().get(key);
  if (hit && hit.until > Date.now()) return hit.session;

  const user = await verify(token);
  if (!user) {
    cache().delete(key);
    return null;
  }
  const profile = await profileOf(user.id, token);

  const rawTenant =
    typeof profile.tenant_id === "string" && profile.tenant_id !== ""
      ? profile.tenant_id
      : user.id;
  const session: Session = {
    userId: user.id,
    email: user.email,
    // **メールで埋めない。** 名簿にそのまま写すので、埋めると氏名の列に
    // メールが入り、「氏名をまだ知らない」が見えなくなる。
    // 変更履歴の「誰が」を空にしない受け皿は `lib/users/context.ts` 側に置く
    displayName: typeof profile.display_name === "string" ? profile.display_name : "",
    plan: typeof profile.plan === "string" ? profile.plan : "",
    // 作業空間 id はディレクトリ名になる。素性の怪しい値はここで落とす
    // （利用者 id に倒すと別人と同居しかねないので、通さず弾く）。
    tenantId: isValidTenantId(rawTenant) ? rawTenant : "",
    idpGroups: user.idpGroups,
  };
  if (session.tenantId === "") return null;

  sweep();
  cache().set(key, { until: Date.now() + CACHE_MS, session });
  return session;
}

/**
 * 発行元が発行した認証 cookie を、そのままの形で取り出す。
 *
 * 要件マップ側の API は `createServerClient`（cookie を読む形）で本人確認しており、
 * **Authorization ヘッダを見ない**。こちらからサーバ間で呼ぶときは、
 * 受け取った cookie をそのまま渡す必要がある。
 * 渡すのは認証 cookie だけに絞る（他の cookie を外へ出す理由が無い）。
 */
export async function currentAuthCookieHeader(): Promise<string | null> {
  if (!isAuthConfigured()) return null;
  try {
    const { cookies } = await import("next/headers");
    const pairs = (await cookies())
      .getAll()
      .filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
      .map((c) => `${c.name}=${c.value}`);
    return pairs.length ? pairs.join("; ") : null;
  } catch {
    return null;
  }
}

/**
 * 本人のアクセストークン。要件マップ側へ本人として問い合わせるためだけに使う。
 *
 * 呼び出し側を増やさないこと。トークンは本人そのものなので、渡した先が増えるほど
 * 漏れる経路が増える。**外部に送ってよいのは発行元（同じアカウント基盤）だけ**。
 */
export async function currentAccessToken(): Promise<string | null> {
  if (!isAuthConfigured()) return null;
  try {
    return await tokenFromRequest();
  } catch {
    return null;
  }
}

/**
 * 入れる人かどうか。**通らない理由を型で分ける** ―― 画面は
 * 「ログインして」と「プランを上げて」を別の案内にする必要があるため。
 */
export async function requireSession(): Promise<Session> {
  const s = await currentSession();
  if (!s) throw new NotAuthenticatedError();
  const allowed = allowedPlans();
  if (allowed.length === 0)
    throw new NotEntitledError(
      "この基盤を使えるプランが設定されていません（FDEMOC_ALLOWED_PLANS）",
    );
  if (!allowed.includes(s.plan))
    throw new NotEntitledError("お使いのプランではこの基盤を利用できません");
  return s;
}

/** 画面の出し分け用: 入れるか、入れないならなぜか。例外を投げない。 */
export async function accessState(): Promise<
  { kind: "open" } | { kind: "session"; session: Session } | { kind: "login" } | { kind: "plan"; reason: string }
> {
  if (!isAuthConfigured()) return { kind: "open" };
  try {
    return { kind: "session", session: await requireSession() };
  } catch (e) {
    if (e instanceof NotEntitledError) return { kind: "plan", reason: e.message };
    return { kind: "login" };
  }
}
