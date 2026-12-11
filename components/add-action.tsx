"use client";

import { useState } from "react";
import { Zap } from "lucide-react";
import { AttrSelect, ValueInput } from "@/components/attr-value-inputs";
import { AddDefForm, Fields, Section, TextField, postDef } from "@/components/add-def-form";

type Attr = { name: string; label: string; type: string; options?: string[] };

/**
 * ノーコードのアクション（機能部品）追加。状態に応じて実行できる業務操作を定義する。
 * 例: 状態=受付 のとき [調査を開始] → 状態=調査中 にする。
 */
export function AddAction({
  objectType,
  attributes,
}: {
  objectType: string;
  attributes: Attr[];
}) {
  const [label, setLabel] = useState("");
  const [id, setId] = useState("");
  const [whenAttr, setWhenAttr] = useState("");
  const [whenVal, setWhenVal] = useState("");
  const [setAttr, setSetAttr] = useState("");
  const [setVal, setSetVal] = useState("");

  const attrOf = (name: string) => attributes.find((a) => a.name === name);

  function reset() {
    setLabel("");
    setId("");
    setWhenAttr("");
    setWhenVal("");
    setSetAttr("");
    setSetVal("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(id) || !setAttr || setVal === "")
      return "表示名・機械キー（英小文字始まり）・効果（属性と値）が必要です。";
    if (whenAttr && whenVal === "") return "実行条件の値を入力してください。";
    return postDef(
      "/api/defs/action",
      {
        action: {
          id,
          label,
          object: objectType,
          when: whenAttr ? [{ attribute: whenAttr, equals: whenVal }] : [],
          set: [{ attribute: setAttr, value: setVal }],
        },
      },
      "保存に失敗しました（機械キー重複などをご確認ください）。",
    );
  }

  return (
    <AddDefForm
      icon={Zap}
      trigger="アクションを追加（ノーコード）"
      title={`「${objectType}」にアクションを追加`}
      onReset={reset}
      submit={submit}
    >
      <Fields>
        <TextField label="表示名（ボタン）" value={label} onChange={setLabel} placeholder="表示名" />
        <TextField
          label="機械キー（英小文字）"
          value={id}
          onChange={setId}
          placeholder="snake_case"
        />
      </Fields>
      <Section hint="実行条件（任意）: この属性がこの値のときだけボタンを出す">
        <AttrSelect
          attributes={attributes}
          value={whenAttr}
          onChange={(v) => {
            setWhenAttr(v);
            setWhenVal("");
          }}
          placeholder="（条件なし）"
        />
        <ValueInput
          attr={attrOf(whenAttr)}
          value={whenVal}
          onChange={setWhenVal}
          disabled={!whenAttr}
        />
      </Section>
      <Section hint="効果: この属性をこの値にする">
        <AttrSelect
          attributes={attributes}
          value={setAttr}
          onChange={(v) => {
            setSetAttr(v);
            setSetVal("");
          }}
          placeholder="（属性を選択）"
        />
        <ValueInput attr={attrOf(setAttr)} value={setVal} onChange={setSetVal} disabled={!setAttr} />
      </Section>
    </AddDefForm>
  );
}
