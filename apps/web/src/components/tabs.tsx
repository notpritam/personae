// apps/web/src/components/tabs.tsx
// Tiny tab nav primitive. Controlled via value/onChange.

import { type ReactElement } from "react";

export interface TabItem {
  id: string;
  label: string;
}

interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
}

export function Tabs({ items, value, onChange }: TabsProps): ReactElement {
  return (
    <div className="border-b flex gap-4">
      {items.map((t) => (
        <button
          key={t.id}
          className={`pb-2 text-sm transition-colors ${
            value === t.id ? "border-b-2 border-blue-600 font-medium" : "text-gray-600 hover:text-gray-900"
          }`}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
