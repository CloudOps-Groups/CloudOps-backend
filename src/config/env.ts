import { config } from "dotenv";

config({ path: ".env" });
config({ path: ".env.local", override: true });

function requireEnv(name: string): string {
  const value = process.env[name];

  if (!value || !value.trim()) {
    throw new Error(
      `Missing required environment variable: ${name}`,
    );
  }

  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 8080),
  frontendUrl:
    process.env.FRONTEND_URL ?? "http://localhost:3000",

  databaseUrl: requireEnv("DATABASE_URL"),

  supabaseUrl: requireEnv("SUPABASE_URL"),
  supabaseServiceRoleKey: requireEnv(
    "SUPABASE_SERVICE_ROLE_KEY",
  ),

  secretEncryptionKey: requireEnv("SECRET_ENCRYPTION_KEY"),

  aiServerUrl:
    process.env.AI_SERVER_URL ?? "http://localhost:8000",
};
