import "server-only";
import { lookup } from "node:dns/promises";
import net from "node:net";

/** Is this address on the public internet (not this server, a home network, or the cloud's own)? */
function isPublic(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return !(
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPublic(v.slice(7));
  return !(v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80"));
}

/**
 * A web page's HTML, for reading a recipe off it. Only public http(s)
 * addresses; small pages; a few seconds at most.
 */
export async function fetchPage(url: string, maxBytes = 3_000_000): Promise<string> {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only web links can be read");
    const addrs = await lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => !isPublic(a.address))) throw new Error("That address can't be read");
    const res = await fetch(u, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; AnchorReminders/1.0)", accept: "text/html,application/xhtml+xml" },
    });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      u = new URL(next, u);
      continue;
    }
    if (!res.ok) throw new Error(`The page answered ${res.status}`);
    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    return new TextDecoder().decode(Buffer.concat(chunks));
  }
  throw new Error("Too many redirects");
}
