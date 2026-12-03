// Applies database migrations (drizzle/). Runs during `npm run build`.
// Uses the direct (non-pooled) Neon connection, as migrations need a session.
import { loadEnvConfig } from "@next/env";
import { driver, neonWsPool, pgPool } from "../src/db/neon";

loadEnvConfig(process.cwd()); // read .env / .env.local like Next does

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) {
    console.log("DATABASE_URL not set; skipping migrations (local dev migrates automatically).");
    return;
  }
  if (driver() === "neon-ws") {
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
    const pool = await neonWsPool(url, 1);
    await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
    await pool.end();
  } else {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = await pgPool(url, 1);
    await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
    await pool.end();
  }
  console.log(`Migrations applied (${driver()}, ${new URL(url).hostname}).`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
