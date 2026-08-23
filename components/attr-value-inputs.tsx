"use client";

import { Input } from "@/components/ui/input";

type Attr = { name: string; label: string; type: string; options?: string[] };

export function AttrSelect({
  attributes,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  attributes: Attr[];
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className="w-full h-9 rounded-md border bg-background px-2 text-sm disabled:opacity-50"
    >
      <option value="">{placeholder}</option>
      {attributes.map((a) => (
        <option key={a.name} value={a.name}>{a.label}</option>
      ))}
    </select>
  );
}

export function ValueInput({
  attr,
  value,
  onChange,
  disabled,
}: {
  attr?: Attr;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  if (attr?.type === "enum" && attr.options) {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full h-9 rounded-md border bg-background px-2 text-sm disabled:opacity-50"
      >
        <option value="">(値を選択)</option>
        {attr.options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    );
  }
  return (
    <Input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      placeholder="値"
    />
  );
}
