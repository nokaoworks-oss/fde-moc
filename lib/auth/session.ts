import { createHash } from "crypto";
import { isValidTenantId } from "@/lib/tenants/id";

export type Session = {
  userId: string;
  email: string;
  displayName: string;
  plan: string;
  tenantId: string;
  idpGroups: string[] | null;
};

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

export function isAccessError(e: unknown): e is AccessError {
  return e instanceof AccessError;
}

const url = () => process.env.SUPABASE_URL?.replace(/\/+$/, "") ?? "";
const anonKey = () => process.env.SUPABASE_ANON_KEY ?? "";

export function isAuthConfigured(): boolean {
  return url() !== "" && anonKey() !== "";
}

function allowedPlans(): string[] {
  return (process.env.FDEMOC_ALLOWED_PLANS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

type Cached = { until: number; session: Session };
const g = globalThis as unknown as { __fdemocSessions?: Map<string, Cached> };
const cache = () => (g.__fdemocSessions ??= new Map());

const CACHE_MS = 60_000;

const FETCH_MS = 5_000;

function sweep(): void {
  const now = Date.now();
  for (const [k, v] of cache()) if (v.until <= now) cache().delete(k);
}

async function tokenFromRequest(): Promise<string | null> {
  const { cookies, headers } = await import("next/headers");
  const auth = (await headers()).get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth);
  if (bearer) return bearer[1].trim();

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
    return raw.includes(".") ? raw : null;
  }
  return null;
}

type AuthUser = { id: string; email: string; idpGroups: string[] | null };
type Profile = { plan?: unknown; tenant_id?: unknown; display_name?: unknown };

function idpGroupsOf(body: unknown): string[] | null {
  if (!body || typeof body !== "object" || !("app_metadata" in body)) return null;
  const meta = (body as { app_metadata: unknown }).app_metadata;
  if (!meta || typeof meta !== "object" || !("groups" in meta)) return null;
  const raw = (meta as { groups: unknown }).groups;
  if (!Array.isArray(raw)) return null;
  return raw.filter((x): x is string => typeof x === "string");
}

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

export async function currentSession(): Promise<Session | null> {
  if (!isAuthConfigured()) return null;

  let token: string | null;
  try {
    token = await tokenFromRequest();
  } catch {
    return null;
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
    displayName: typeof profile.display_name === "string" ? profile.display_name : "",
    plan: typeof profile.plan === "string" ? profile.plan : "",
    tenantId: isValidTenantId(rawTenant) ? rawTenant : "",
    idpGroups: user.idpGroups,
  };
  if (session.tenantId === "") return null;

  sweep();
  cache().set(key, { until: Date.now() + CACHE_MS, session });
  return session;
}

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

export async function currentAccessToken(): Promise<string | null> {
  if (!isAuthConfigured()) return null;
  try {
    return await tokenFromRequest();
  } catch {
    return null;
  }
}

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
