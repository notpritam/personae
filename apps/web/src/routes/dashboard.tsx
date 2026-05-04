// apps/web/src/routes/dashboard.tsx
// Empty state + avatar list. Default landing page after onboarding.

import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { api, type AvatarSummary } from "../lib/api.js";
import { AvatarCard } from "../components/avatar-card.js";

export function Dashboard(): ReactElement {
  const [avatars, setAvatars] = useState<AvatarSummary[] | null>(null);

  useEffect(() => {
    api.listAvatars().then(setAvatars);
  }, []);

  if (avatars === null) return <div className="p-8">loading…</div>;

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <header className="flex justify-between items-center">
        <h1 className="text-2xl font-semibold">Personae</h1>
        <div className="flex gap-2">
          <Link to="/onboarding" className="px-4 py-2 border rounded text-sm text-gray-700 hover:bg-gray-50">
            Settings
          </Link>
          <Link to="/avatars/new" className="px-4 py-2 bg-blue-600 text-white rounded">
            + New avatar
          </Link>
        </div>
      </header>
      {avatars.length === 0 ? (
        <div className="mt-12 text-center text-gray-600">
          <p>No avatars yet.</p>
          <Link to="/avatars/new" className="mt-4 inline-block px-4 py-2 bg-blue-600 text-white rounded">
            Create your first
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-4">
          {avatars.map((a) => (
            <AvatarCard key={a.name} name={a.name} tagline={a.tagline} />
          ))}
        </div>
      )}
    </div>
  );
}
