// Database connections for Neon Postgres.
//
// DATABASE_URL           pooled (-pooler) connection: the app's queries
// DATABASE_URL_UNPOOLED  direct connection: migrations (scripts/migrate.ts)
//
// DATABASE_DRIVER picks how to connect:
//   "pg" (default)  node-postgres over TCP. Use this on Vercel (Fluid compute)
//                   and any normal Node host.
//   "neon-ws"       Neon's serverless driver over WebSockets (port 443). For
//                   hosts that can't open Postgres TCP connections, such as
//                   sandboxes that only allow HTTPS through a proxy. Honors
//                   HTTPS_PROXY.
import type { Pool as PgPool } from "pg";
import type { Pool as NeonPool } from "@neondatabase/serverless";

export type Driver = "pg" | "neon-ws";

export function driver(): Driver {
  return process.env.DATABASE_DRIVER === "neon-ws" ? "neon-ws" : "pg";
}

export async function pgPool(connectionString: string, max: number): Promise<PgPool> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString, max, idleTimeoutMillis: 5_000 });
  // On Vercel Fluid compute, keep the function alive until idle clients are
  // released, so connections aren't leaked when an instance suspends.
  // Elsewhere this does nothing.
  const { attachDatabasePool } = await import("@vercel/functions");
  attachDatabasePool(pool);
  return pool;
}

export async function neonWsPool(connectionString: string, max: number): Promise<NeonPool> {
  const { Pool, neonConfig } = await import("@neondatabase/serverless");
  const { default: WebSocket } = await import("ws");
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (proxy) {
    const { HttpsProxyAgent } = await import("https-proxy-agent");
    const agent = new HttpsProxyAgent(proxy);
    neonConfig.webSocketConstructor = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols, { agent });
      }
    };
  } else {
    neonConfig.webSocketConstructor = WebSocket;
  }
  return new Pool({ connectionString, max });
}
