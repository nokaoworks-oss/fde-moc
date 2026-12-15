export type WriteMode = "replace" | "append" | "merge";

export const WRITE_MODES: Record<WriteMode, { label: string; desc: string }> = {
  replace: {
    label: "全置換",
    desc: "既存の全行を削除し、新しい行で置き換えます（洗い替え）。",
  },
  append: {
    label: "追記",
    desc: "既存の行を残したまま、新しい行を足します。主キーが既存の行とぶつかると止まります。",
  },
  merge: {
    label: "差分マージ",
    desc: "主キーで照合し、一致する行は上書き・無い行は追加します。",
  },
};

export const WRITE_MODE_ORDER: WriteMode[] = ["replace", "append", "merge"];

export function writeModeLabel(mode: string): string {
  return WRITE_MODES[mode as WriteMode]?.label ?? mode;
}

export function isWriteMode(v: string): v is WriteMode {
  return v in WRITE_MODES;
}
