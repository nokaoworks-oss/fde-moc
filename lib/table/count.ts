export function countText(filtered: boolean, total: number, matched: number, shown: number): string {
  const n = (v: number) => v.toLocaleString("ja-JP");
  const head = filtered ? `絞り込み後 ${n(matched)} 件（全体 ${n(total)} 件）` : `全 ${n(total)} 件`;
  return matched > shown ? `${head}のうち ${n(shown)} 件を表示` : head;
}
