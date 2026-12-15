import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

function isInternal(ip: string): boolean {
  const v = isIP(ip);
  if (v === 6) {
    const s = ip.toLowerCase();
    const m = s.match(/^::ffff:([0-9.]+)$/);
    if (m) return isInternal(m[1]);
    if (s === "::1" || s === "::") return true;
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
  }
  if (v !== 4) return true;
  const [a, b] = ip.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function allowedHosts(): string[] {
  return (process.env.FDEMOC_OUTBOUND_ALLOW ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

async function assertExternal(raw: string): Promise<void> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`接続先の URL が正しくありません: ${raw}`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:")
    throw new Error(`接続先は http/https だけです: ${u.protocol}`);
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (allowedHosts().includes(host)) return;
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (!ips.length) throw new Error(`接続先の名前を解決できません: ${host}`);
  if (ips.some(isInternal))
    throw new Error(
      `接続先が内部のアドレスです（${host}）。社内のシステムに繋ぐなら FDEMOC_OUTBOUND_ALLOW に挙げてください`,
    );
}

export async function fetchExternal(url: string, init: RequestInit = {}): Promise<Response> {
  let target = url;
  for (let hop = 0; hop < 4; hop++) {
    await assertExternal(target);
    const res = await fetch(target, { ...init, redirect: "manual" });
    if (res.status < 300 || res.status > 399) return res;
    const loc = res.headers.get("location");
    if (!loc) return res;
    target = new URL(loc, target).toString();
  }
  throw new Error("転送が多すぎます");
}
