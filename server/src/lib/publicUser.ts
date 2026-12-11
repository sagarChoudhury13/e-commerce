import type { Role, address } from "../../generated/prisma/client.ts";

// Fields of the `users` model that are safe to expose to clients.
// This is an allowlist: `password` (and any future sensitive column)
// can never leak through a query that uses this select.
export const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  defaultShippingAddress: true,
  defaultBillingAddress: true,
  createdAt: true,
  updatedAt: true,
} as const;

// Compile-time counterpart of publicUserSelect. Using this as the type of
// `req.user` makes any future `req.user.password` access a type error.
export interface PublicUser {
  id: number;
  name: string | null;
  email: string;
  role: Role;
  defaultShippingAddress: number | null;
  defaultBillingAddress: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PublicUserWithAddresses = PublicUser & { address: address[] };
