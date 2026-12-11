"use client";

import { useState } from "react";
import { Workflow } from "lucide-react";
import { Input } from "@/components/ui/input";
import { AttrSelect, ValueInput } from "@/components/attr-value-inputs";
import { StyledSelect } from "@/components/ui/styled-select";
import { AddDefForm, Fields, Section, TextField, postDef } from "@/components/add-def-form";

type Attr = { name: string; label: string; type: string; options?: string[] };
type Effect = { value: string; label: string }; // value = "action:<id>" | "flow:<id>"

/** 発火イベントの選択肢（拡張ポイント: schema の triggerEvent と対応）。 */
const EVENTS: [string, string][] = [
  ["object.created", "オブジェクトが作成されたとき"],
  ["object.changed", "属性が特定の値に変化したとき"],
  ["dataset.updated", "データセットが更新されたとき"],
  ["webhook", "外部API連携で呼ばれたとき（Webhook）"],
  ["schedule", "定期監視（スケジュール）"],
];

/**
 * ノーコードのトリガー（自動化部品）追加。「(イベント × フィルタ) → 後続処理」を宣言する。
 * 例: 状態=承認済 に変化したとき → 既存の「通知する」アクションを自動実行。
 */
export function AddTrigger({
  objectType,
  attributes,
  effects,
}: {
  objectType: string;
  attributes: Attr[];
  effects: Effect[];
}) {
  const [label, setLabel] = useState("");
  const [id, setId] = useState("");
  const [event, setEvent] = useState("object.changed");
  const [dataset, setDataset] = useState("");
  const [whenAttr, setWhenAttr] = useState("");
  const [whenVal, setWhenVal] = useState("");
  const [effect, setEffect] = useState("");

  const attrOf = (name: string) => attributes.find((a) => a.name === name);

  function reset() {
    setLabel("");
    setId("");
    setEvent("object.changed");
    setDataset("");
    setWhenAttr("");
    setWhenVal("");
    setEffect("");
  }

  async function submit() {
    if (!label.trim() || !/^[a-z][a-z0-9_]*$/.test(id) || !effect)
      return "表示名・機械キー（英小文字始まり）・後続処理が必要です。";
    if (event === "dataset.updated" && !dataset.trim())
      return "監視するデータセットIDを入力してください。";
    if (whenAttr && whenVal === "") return "フィルタ条件の値を入力してください。";

    const on: Record<string, unknown> = { on: event, object: objectType };
    if (event === "dataset.updated") on.dataset = dataset.trim();
    if (event === "schedule") on.every = "hourly";

    const [kind, ref] = effect.split(":");
    return postDef(
      "/api/defs/trigger",
      {
        trigger: {
          id,
          label,
          on,
          when: whenAttr ? [{ attribute: whenAttr, equals: whenVal }] : [],
          effect: kind === "action" ? { kind: "action", action: ref } : { kind: "flow", flow: ref },
        },
      },
      "保存に失敗しました（機械キー重複・未知のアクション等をご確認ください）。",
    );
  }

  // どのイベントでも when は使えるが UI は共通
  const filterable = event !== "dataset.updated";

  return (
    <AddDefForm
      icon={Workflow}
      trigger="トリガーを追加（ノーコード）"
      title={`「${objectType}」にトリガーを追加`}
      onReset={reset}
      submit={submit}
    >
      <Fields>
        <TextField label="表示名" value={label} onChange={setLabel} placeholder="表示名" />
        <TextField
          label="機械キー（英小文字）"
          value={id}
          onChange={setId}
          placeholder="snake_case"
        />
      </Fields>
      <Section hint="発火イベント（いつ）" grid={false}>
        <StyledSelect value={event} onChange={setEvent} options={EVENTS} />
        {event === "dataset.updated" && (
          <Input
            value={dataset}
            onChange={(e) => setDataset(e.target.value)}
            placeholder="監視するデータセットID"
          />
        )}
      </Section>
      <Section hint="フィルタ条件（任意）: 対象の属性がこの値のときだけ発火">
        <AttrSelect
          attributes={attributes}
          value={whenAttr}
          onChange={(v) => {
            setWhenAttr(v);
            setWhenVal("");
          }}
          placeholder="（条件なし）"
          disabled={!filterable}
        />
        <ValueInput
          attr={attrOf(whenAttr)}
          value={whenVal}
          onChange={setWhenVal}
          disabled={!whenAttr}
        />
      </Section>
      <Section hint="後続処理（何をする）: 既存の部品を実行" grid={false}>
        <StyledSelect
          value={effect}
          onChange={setEffect}
          options={[
            ["", "（アクション/フローを選択）"],
            ...effects.map((ef) => [ef.value, ef.label] as [string, string]),
          ]}
        />
        {effects.length === 0 && (
          <p className="text-xs text-muted-foreground">
            先に「アクションを追加」で後続処理となる部品を作成してください。
          </p>
        )}
      </Section>
    </AddDefForm>
  );
}
