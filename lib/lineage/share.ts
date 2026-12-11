import type { LineageNode } from "./types";

/**
 * 来歴ファイルを `data:raw` を持たない人に見せるときに落とすもの。
 *
 * **来歴は「どこから来たか」であって「中に何が入っているか」ではない。**
 * 列名と行数は raw の中身で、来歴の筋とは別物 ―― 列名だけでも
 * 「氏名」「口座番号」のように、何を持っている表なのかが分かる。
 * 落としても、図の形・更新の新しさ・ビルドの成否・issue の数は残るので、
 * 「この数字はどこから来たか」には答えられる。
 *
 * 管理者が選んだノードであっても落とす ―― 選んだのは
 * 「この表が上流にある」であって、「列名を公開する」ではない。
 */
export function stripRawDetail(node: LineageNode): LineageNode {
  const state = { ...node.state };
  delete state.columns;
  delete state.rowCount;
  return { ...node, state };
}
