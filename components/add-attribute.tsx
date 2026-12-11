"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { AttributeType } from "@/lib/ontology/schema";
import { StyledSelect } from "@/components/ui/styled-select";
import { AddDefForm, Field, Fields, TextField, postDef } from "@/components/add-def-form";

const TYPES: [AttributeType, string][] = [
  ["string", "文字列"],
  ["number", "数値"],
  ["date", "日付"],
  ["boolean", "真偽"],
  ["enum", "選択肢(enum)"],
];

/**
 * ノーコードの属性追加フォーム。コードを書かずに、人がオブジェクト定義に属性を足せる。
 * AI確定と同じ経路（applyOntologyDiff）を通るので、表・詳細・集計が自動で追従する。
 */
export function AddAttribute({ objectType }: { objectType: string }) {
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<AttributeType>("string");
  const [optionsText, setOptionsText] = useState("");

  function reset() {
    setLabel("");
    setName("");
    setType("string");
    setOptionsText("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(name))
      return "表示名と、英小文字/数字/_の機械キー（先頭は英字）が必要です。";
    const options = optionsText
      .split(/[,、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (type === "enum" && options.length === 0)
      return "選択肢(enum)には候補を1つ以上入力してください。";
    return postDef(
      "/api/defs/attribute",
      {
        objectType,
        attribute: { name, label, type, ...(type === "enum" ? { options } : {}), origin: "manual" },
      },
      "保存に失敗しました（機械キー重複などをご確認ください）。",
    );
  }

  return (
    <AddDefForm
      icon={Plus}
      trigger="属性を追加（ノーコード）"
      title={`「${objectType}」に属性を追加`}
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
        <Field label="型">
          <StyledSelect value={type} onChange={(v) => setType(v as AttributeType)} options={TYPES} />
        </Field>
        {type === "enum" && (
          <TextField
            label="選択肢（カンマ区切り）"
            value={optionsText}
            onChange={setOptionsText}
            placeholder="有, 無"
          />
        )}
      </Fields>
    </AddDefForm>
  );
}
