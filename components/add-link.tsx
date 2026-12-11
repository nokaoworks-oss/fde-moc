"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { StyledSelect } from "@/components/ui/styled-select";
import { AddDefForm, Field, Fields, TextField, postDef } from "@/components/add-def-form";

/**
 * ノーコードの関係（リンク型）追加。相手オブジェクト・名称・多重度を選んで定義に足す。
 * 追加後、取込画面の「リンク←列」で結合キー列を割り当てて取込めば関係が張られる。
 */
export function AddLink({
  objectType,
  objects,
}: {
  objectType: string;
  objects: { type: string; label: string }[];
}) {
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [to, setTo] = useState("");
  const [cardinality, setCardinality] = useState<"one" | "many">("one");

  function reset() {
    setLabel("");
    setName("");
    setTo("");
    setCardinality("one");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(name) || !to)
      return "表示名・機械キー（英小文字始まり）・相手オブジェクトが必要です。";
    return postDef(
      "/api/defs/link",
      { objectType, link: { name, label, to, cardinality } },
      "保存に失敗しました（機械キー重複などをご確認ください）。",
    );
  }

  return (
    <AddDefForm
      icon={Link2}
      trigger="関係を追加（ノーコード）"
      title={`「${objectType}」に関係を追加`}
      onReset={reset}
      submit={submit}
    >
      <Fields>
        <TextField label="表示名" value={label} onChange={setLabel} placeholder="表示名" />
        <TextField
          label="機械キー（英小文字）"
          value={name}
          onChange={setName}
          placeholder="snake_case"
        />
        <Field label="相手オブジェクト">
          <StyledSelect
            value={to}
            onChange={setTo}
            options={[["", "（選択）"], ...objects.map((o) => [o.type, o.label] as [string, string])]}
          />
        </Field>
        <Field label="多重度">
          <StyledSelect
            value={cardinality}
            onChange={(v) => setCardinality(v as "one" | "many")}
            options={[
              ["one", "1対1（one）"],
              ["many", "1対多（many）"],
            ]}
          />
        </Field>
      </Fields>
    </AddDefForm>
  );
}
