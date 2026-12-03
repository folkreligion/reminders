import "server-only";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { driver, neonWsPool, pgPool } from "./neon";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;

// Cache across hot reloads in dev so we don't open the local database twice.
const g = globalThis as unknown as { __db?: Promise<DB> };

export function getDb(): Promise<DB> {
  if (!g.__db) {
    g.__db = init().catch((e) => {
      g.__db = undefined; // let the next request retry
      throw e;
    });
  }
  return g.__db;
}

async function init(): Promise<DB> {
  // Neon Postgres (pooled connection string). See ./neon.ts for drivers.
  const url = process.env.DATABASE_URL;
  if (url) {
    if (driver() === "neon-ws") {
      const { drizzle } = await import("drizzle-orm/neon-serverless");
      // Same query API as node-postgres; the cast keeps one DB type app-wide.
      return drizzle(await neonWsPool(url, 5), { schema }) as unknown as DB;
    }
    return drizzlePg(await pgPool(url, 5), { schema });
  }
  if (process.env.NODE_ENV === "production" && !process.env.ALLOW_LOCAL_DB) {
    throw new Error("DATABASE_URL is not set");
  }
  // Local development: an embedded Postgres (PGlite) stored in .data/
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = process.env.PGLITE_DIR ?? ".data/pglite";
  const { mkdirSync } = await import("node:fs");
  mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db as unknown as DB;
}

export { schema };
