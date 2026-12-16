import dotenv from "dotenv";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
// Dev layout (src/secrets.ts): ../.env is the project root.
// Build layout (dist/src/secrets.js): ../../.env is the project root.
const envCandidates = [resolve(dir, "../../.env"), resolve(dir, "../.env")];
const envPath = envCandidates.find((p) => existsSync(p)) ?? envCandidates[1];
dotenv.config({ path: envPath });

const REQUIRED_ENV = [
  "DATABASE_URL",
  "JWT_SECRET",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
] as const;

const missing = REQUIRED_ENV.filter((key) => !process.env[key]);
if (missing.length > 0) {
  throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
}

if (process.env.JWT_SECRET!.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters long");
}

export const PORT = process.env.PORT ?? "5000";

export const DATABASE_URL = process.env.DATABASE_URL;

export const JWT_SECRET = process.env.JWT_SECRET!

export const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME!

export const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY!

export const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET!
