// packages/types/src/ids.ts
// Typed branded identifiers — distinguishes AvatarId from PersonId at the type level.

export type AvatarId = string & { readonly __brand: "AvatarId" };
export type PersonId = string & { readonly __brand: "PersonId" };

export const asAvatarId = (s: string): AvatarId => s as AvatarId;
export const asPersonId = (s: string): PersonId => s as PersonId;

export type Platform =
  | "instagram"
  | "facebook"
  | "whatsapp"
  | "telegram"
  | "x"
  | "gmail"
  | "discord"
  | "playground"
  | "cli";
