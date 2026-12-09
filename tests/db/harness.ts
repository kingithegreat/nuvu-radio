import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const root = path.resolve(__dirname, "../..");
export const DATABASE_URL = process.env.DATABASE_URL;
export const dbAvailable = Boolean(DATABASE_URL);
if (!dbAvailable && process.env.REQUIRE_DB === "1") {
  throw new Error("REQUIRE_DB=1 but DATABASE_URL is not set");
}

export function migrationSql(): string[] {
  const dir = path.join(root, "supabase/migrations");
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(path.join(dir, f), "utf8"));
}

/** Creates a throwaway database, applies shim + migrations + seed, returns a client connected as the owner. */
export async function freshDatabase(): Promise<{ client: pg.Client; drop: () => Promise<void> }> {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  const name = `nuvu_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  await admin.query(`create database ${name}`);
  const url = new URL(DATABASE_URL!);
  url.pathname = "/" + name;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  await client.query(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
  for (const sql of migrationSql()) await client.query(sql);
  await client.query(readFileSync(path.join(root, "supabase/seed.sql"), "utf8"));
  return {
    client,
    drop: async () => {
      await client.end();
      await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    },
  };
}

/** Runs fn inside a transaction as an API caller (anon, or authenticated with auth.uid() = uid), then rolls back. */
export async function as<T>(client: pg.Client, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await client.query("begin");
  try {
    await client.query(`set local role ${uid ? "authenticated" : "anon"}`);
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(uid ? { sub: uid, role: "authenticated" } : { role: "anon" })]);
    return await fn();
  } finally {
    await client.query("rollback");
  }
}
