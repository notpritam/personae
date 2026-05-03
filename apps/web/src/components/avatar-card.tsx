// apps/web/src/components/avatar-card.tsx
// Card showing one avatar's name + tagline; links to detail page.

import { type ReactElement } from "react";
import { Link } from "react-router-dom";

interface AvatarCardProps {
  name: string;
  tagline: string;
}

export function AvatarCard({ name, tagline }: AvatarCardProps): ReactElement {
  return (
    <Link
      to={`/avatars/${encodeURIComponent(name)}`}
      className="block p-4 border rounded hover:shadow transition-shadow"
    >
      <h2 className="font-semibold">{name}</h2>
      <p className="text-sm text-gray-600 mt-1">{tagline}</p>
    </Link>
  );
}
