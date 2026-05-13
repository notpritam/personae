// apps/web/src/components/coming-soon.tsx
// Generic placeholder for routes whose feature ships in a later phase
// (Notifications, Insights, etc.).

import type { ReactElement } from "react";

export function ComingSoon({ title }: { title: string }): ReactElement {
  return (
    <div className="p-12 max-w-2xl mx-auto text-center">
      <h1 className="text-2xl font-semibold mb-2">{title}</h1>
      <p className="text-gray-600">Coming soon.</p>
    </div>
  );
}
