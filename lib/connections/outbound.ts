import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

/**
 * 外向きの HTTP を 1 か所に集める関門（server 専用）。
 *
 * 接続（defs/connections）の取得先・送信先は利用者が画面から決められる。宛先の検証が
 * `z.string().url()` だけだったので、`http://127.0.0.1:...`・社内のネットワーク・
 * クラウドのメタデータ（169.254.169.254）に向けて **サーバから** 叩かせることができた
 * （SSRF）。応答は行として画面に返るので、読めてしまう。
 *
 * ここで止めるのは「宛先が内部かどうか」だけ。**どの宛先を許すかという判定は
 * defs に置かない** ―― defs は作業空間の人が画面から編集できるので、許可の判定を
 * そこに置くと、入る側が関門を書き換えられる（規約の唯一の例外と同じ理由）。
 * 社内のシステムに繋ぐ必要がある運用では `FDEMOC_OUTBOUND_ALLOW`（ホスト名をカンマ区切り）
 * に挙げる。未設定なら内部宛は一切許さない ―― 忘れたときにうるさく壊れる側へ倒す。
 */

/** 名前解決の結果が内部向けなら true（v4 は特殊用途ブロック、v6 は loopback/ULA/link-local）。 */
function isInternal(ip: string): boolean {
  const v = isIP(ip);
  if (v === 6) {
    const s = ip.toLowerCase();
    // v4 射影（::ffff:10.0.0.1）は埋め込まれた v4 で判定する
    const m = s.match(/^::ffff:([0-9.]+)$/);
    if (m) return isInternal(m[1]);
    if (s === "::1" || s === "::") return true;
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
  }
  if (v !== 4) return true; // 解決できない形は通さない
  const [a, b] = ip.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local（クラウドのメタデータ）
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // マルチキャスト・予約・255.255.255.255
  return false;
}

function allowedHosts(): string[] {
  return (process.env.FDEMOC_OUTBOUND_ALLOW ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/** 宛先を 1 つ確かめる。通らなければ理由を添えて投げる。 */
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

/**
 * 検証したうえで取得する。リダイレクトは自分で追う ―― 自動追跡のままだと
 * 1 回目だけ外部で、転送先が内部という抜け道が残る（追跡のたびに確かめ直す）。
 *
 * 名前解決してから繋ぐまでの僅かな隙に別のアドレスへ差し替える手口（DNS rebinding）は
 * ここでは防げない。解決した IP に固定するには fetch の下（dispatcher）に手を入れる
 * 必要があり、そこまでは踏み込んでいない。
 */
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
