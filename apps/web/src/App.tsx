// apps/web/src/App.tsx
// Top-level routes. Placeholder; Tasks 17-20 implement the actual screens.

import { type ReactElement } from "react";
import { Route, Routes } from "react-router-dom";

export function App(): ReactElement {
  return (
    <Routes>
      <Route
        path="/"
        element={<div className="p-8">Personae — frontend skeleton. Routes wired in Tasks 17-20.</div>}
      />
    </Routes>
  );
}
