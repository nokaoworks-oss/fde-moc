/**
 * デモ用サンプルデータ生成（合成データのみ・実在の個人とは無関係）。
 * 石川県・能登を題材に、ID整合の取れた CSV / Excel を data/samples に出力する。
 * 実行: npm run gen
 */
import { writeFileSync, mkdirSync } from "fs";
import path from "path";
import * as XLSX from "xlsx";
import { evaluateRule } from "../lib/rules/evaluate";
import { ruleDef } from "../lib/ontology/schema";
import paymentJson from "../defs/rules/payment.json";

const paymentRule = ruleDef.parse(paymentJson);

const OUT = path.join(process.cwd(), "data", "samples");
mkdirSync(OUT, { recursive: true });

// 決定的な擬似乱数（再現性のため）
let seed = 20240101;
function rnd(): number {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(rnd() * arr.length)];
}
function weighted<T>(items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [v, w] of items) {
    if ((r -= w) <= 0) return v;
  }
  return items[0][0];
}
const pad = (n: number, w = 3) => String(n).padStart(w, "0");

const SURNAMES = ["山本", "中村", "小林", "加藤", "吉田", "山田", "佐々木", "松本", "井上", "木村", "林", "斎藤"];
const GIVEN = ["一郎", "花子", "健太", "美咲", "茂", "京子", "大輔", "幸子", "翔", "由美", "正", "和子"];
const CITIES = ["輪島市", "珠洲市", "七尾市", "能登町", "穴水町"];
const TOWNS = ["河井町", "宝立町", "和倉町", "宇出津", "大町"];

function jname(): string {
  return pick(SURNAMES) + pick(GIVEN);
}
function birthdate(): string {
  const y = 1940 + Math.floor(rnd() * 70);
  const m = 1 + Math.floor(rnd() * 12);
  const d = 1 + Math.floor(rnd() * 28);
  return `${y}-${pad(m, 2)}-${pad(d, 2)}`;
}
function addr(): string {
  return `石川県${pick(CITIES)}${pick(TOWNS)}${1 + Math.floor(rnd() * 30)}-${1 + Math.floor(rnd() * 20)}`;
}
function date2024(): string {
  const m = 1 + Math.floor(rnd() * 3);
  const d = 1 + Math.floor(rnd() * 28);
  return `2024-${pad(m, 2)}-${pad(d, 2)}`;
}

function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(",")];
  for (const r of rows) lines.push(headers.map((h) => esc(r[h])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM 付き
}
function writeCsv(file: string, rows: Record<string, unknown>[]) {
  writeFileSync(path.join(OUT, file), toCsv(rows), "utf8");
}
function writeXlsx(file: string, sheet: string, rows: Record<string, unknown>[]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheet);
  XLSX.writeFile(wb, path.join(OUT, file));
}

const N_HOUSEHOLDS = 40;

const buildings: Record<string, unknown>[] = [];
const households: Record<string, unknown>[] = [];
const residents: Record<string, unknown>[] = [];
const surveyByBuilding: Record<string, string> = {};

let residentSeq = 0;
for (let i = 1; i <= N_HOUSEHOLDS; i++) {
  const hid = "H" + pad(i);
  const bid = "B" + pad(i);
  const address = addr();
  buildings.push({
    家屋ID: bid,
    所在地: address,
    構造: weighted([["木造", 6], ["鉄骨", 2], ["RC", 1], ["その他", 1]]),
    建築年: 1965 + Math.floor(rnd() * 55),
  });
  const head = jname();
  const members = 1 + Math.floor(rnd() * 4);
  households.push({ 世帯ID: hid, 世帯主: head, 住所: address, 世帯人数: members, 家屋ID: bid });
  for (let m = 0; m < members; m++) {
    residentSeq++;
    residents.push({
      住民ID: "R" + pad(residentSeq),
      氏名: m === 0 ? head : jname(),
      生年月日: birthdate(),
      住所: address,
      要配慮事由: weighted([["なし", 5], ["高齢", 3], ["障害", 1], ["独居", 1], ["妊産婦", 1]]),
      世帯ID: hid,
    });
  }
}

const staff: Record<string, unknown>[] = [
  { 職員ID: "ST01", 氏名: jname(), 所属: "防災安全課" },
  { 職員ID: "ST02", 氏名: jname(), 所属: "福祉課" },
  { 職員ID: "ST03", 氏名: jname(), 所属: "税務課" },
  { 職員ID: "ST04", 氏名: jname(), 所属: "市民課" },
  { 職員ID: "ST05", 氏名: jname(), 所属: "防災安全課" },
];

const shelters: Record<string, unknown>[] = [
  { 避難所ID: "SH1", 名称: "市立体育館", 定員: 300, 地区: "中央" },
  { 避難所ID: "SH2", 名称: "第一小学校", 定員: 180, 地区: "東部" },
  { 避難所ID: "SH3", 名称: "公民館", 定員: 80, 地区: "西部" },
  { 避難所ID: "SH4", 名称: "総合福祉センター", 定員: 120, 地区: "南部" },
];

// 要支援者名簿: 要配慮事由が「なし」以外の住民を登録
const registry: Record<string, unknown>[] = [];
let regSeq = 0;
for (const r of residents) {
  if (r["要配慮事由"] === "なし") continue;
  regSeq++;
  registry.push({
    名簿ID: "REG" + pad(regSeq),
    住民ID: r["住民ID"],
    同意区分: weighted([["同意", 4], ["不同意", 1]]),
    避難支援者: jname(),
    個別避難計画: weighted([["作成済", 3], ["未作成", 2]]),
    避難所ID: pick(shelters)["避難所ID"],
  });
}

// 家屋被害調査: 全家屋に1件
const surveys: Record<string, unknown>[] = [];
let svSeq = 0;
for (const b of buildings) {
  svSeq++;
  const sid = "SV" + pad(svSeq);
  surveyByBuilding[String(b["家屋ID"])] = sid;
  surveys.push({
    調査ID: sid,
    家屋ID: b["家屋ID"],
    被害程度: weighted([
      ["全壊", 12], ["大規模半壊", 13], ["中規模半壊", 15],
      ["半壊", 25], ["準半壊", 15], ["一部損壊", 20],
    ]),
    調査日: date2024(),
  });
}
const levelBySurvey: Record<string, string> = {};
for (const s of surveys) levelBySurvey[String(s["調査ID"])] = String(s["被害程度"]);

// 罹災証明申請: 7割の世帯が申請
const certs: Record<string, unknown>[] = [];
const payments: Record<string, unknown>[] = [];
let rcSeq = 0;
let skSeq = 0;
for (const h of households) {
  if (rnd() > 0.7) continue;
  rcSeq++;
  const rcId = "RC" + pad(rcSeq);
  const bid = String(h["家屋ID"]);
  const svId = surveyByBuilding[bid];
  certs.push({
    罹災ID: rcId,
    世帯ID: h["世帯ID"],
    家屋ID: bid,
    調査ID: svId,
    受付日: date2024(),
    状態: weighted([["受付", 2], ["調査中", 3], ["交付済", 5]]),
  });
  // 支援金申請（被害程度から算定）
  skSeq++;
  const pay = evaluateRule(paymentRule, levelBySurvey[svId]);
  payments.push({
    支援金ID: "SK" + pad(skSeq),
    罹災ID: rcId,
    支給区分: pay.payment_category,
    支給額: pay.amount,
    状態: pay.amount === 0 ? "不支給" : weighted([["申請", 1], ["審査中", 2], ["支給決定", 3]]),
  });
}

writeCsv("residents.csv", residents);
writeCsv("households.csv", households);
writeCsv("buildings.csv", buildings);
writeCsv("staff.csv", staff);
writeCsv("shelters.csv", shelters);
writeCsv("damage_cert.csv", certs);
writeCsv("support_payment.csv", payments);
writeXlsx("support_registry.xlsx", "名簿", registry);
writeXlsx("damage_survey.xlsx", "調査", surveys);

console.log(
  `生成完了: 住民${residents.length} 世帯${households.length} 家屋${buildings.length} ` +
    `名簿${registry.length} 調査${surveys.length} 罹災証明${certs.length} 支援金${payments.length}`,
);
