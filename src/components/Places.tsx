"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { ReminderDTO, Spot } from "@/lib/types";
import type { Patch } from "./api";

/** Google Maps directions to a place (opens the Google Maps app on phones that have it). */
export function directionsUrl(r: Pick<ReminderDTO, "title" | "spot">) {
  const dest = r.spot ? `${r.spot.lat},${r.spot.lng}` : r.title;
  const q = new URLSearchParams({ api: "1", destination: dest });
  return `https://www.google.com/maps/dir/?${q}`;
}

export type FoundSpot = { spot: Spot; website: string | null; cuisine: string | null };

/** Kinds of food to pick from (any other can be typed). */
export const CUISINES = [
  "American", "Bakery", "Barbecue", "Breakfast", "Burgers", "Cafe", "Chinese", "Dessert", "Ethiopian", "French", "Greek",
  "Indian", "Italian", "Japanese", "Korean", "Mediterranean", "Mexican", "Middle Eastern", "Pizza", "Ramen", "Sandwiches",
  "Seafood", "Spanish", "Steakhouse", "Sushi", "Tacos", "Thai", "Vegan", "Vegetarian", "Vietnamese",
];

/** OpenStreetMap's cuisine tag ("thai;noodle", "ice_cream") → "Thai". */
export function cuisineLabel(tag: string | undefined | null): string | null {
  const first = tag?.split(";")[0]?.trim().replace(/_/g, " ");
  if (!first) return null;
  const known = CUISINES.find((c) => c.toLowerCase() === first.toLowerCase());
  return known ?? first.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Search OpenStreetMap for a place by name, from the browser. */
export async function findSpots(q: string, near?: { lat: number; lng: number } | null): Promise<FoundSpot[]> {
  const p = new URLSearchParams({ format: "jsonv2", q, limit: "6", extratags: "1", addressdetails: "1" });
  if (near) {
    const d = 0.6; // about 40 miles: a hint, not a hard limit
    p.set("viewbox", `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
  }
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${p}`, { headers: { Accept: "application/json" } });
  if (!res.ok) return [];
  type Hit = { lat: string; lon: string; name?: string; display_name: string; extratags?: Record<string, string> };
  const hits = (await res.json()) as Hit[];
  return hits.map((h) => {
    const parts = h.display_name.split(", ");
    const name = h.name || parts[0];
    const address = parts.filter((x) => x !== name).slice(0, 4).join(", ");
    const site = h.extratags?.website ?? h.extratags?.["contact:website"] ?? null;
    return {
      spot: { name, address: address || undefined, lat: Number(h.lat), lng: Number(h.lon) },
      website: site ? (/^https?:\/\//.test(site) ? site : `https://${site}`) : null,
      cuisine: cuisineLabel(h.extratags?.cuisine),
    };
  });
}

/** Middle of the places already saved, to search near them. */
export function centerOf(items: ReminderDTO[]) {
  const s = items.map((r) => r.spot).filter((x): x is Spot => !!x);
  if (!s.length) return null;
  return { lat: s.reduce((a, b) => a + b.lat, 0) / s.length, lng: s.reduce((a, b) => a + b.lng, 0) / s.length };
}

/** A map with a pin for each place; tapping a pin opens it. */
export function PlacesMap({ items, onOpen, height = 300 }: { items: ReminderDTO[]; onOpen: (r: ReminderDTO) => void; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<import("leaflet").Map | null>(null);
  const layer = useRef<import("leaflet").LayerGroup | null>(null);
  const [L, setL] = useState<typeof import("leaflet") | null>(null);
  const withSpots = items.filter((r) => r.spot);

  useEffect(() => {
    let off = false;
    import("leaflet").then((mod) => !off && setL(mod.default ?? mod));
    return () => {
      off = true;
    };
  }, []);

  useEffect(() => {
    if (!L || !box.current || map.current) return;
    map.current = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([39.5, -98.35], 3);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, [L]);

  const key = withSpots.map((r) => `${r.id}:${r.spot!.lat},${r.spot!.lng}:${r.title}`).join("|");
  useEffect(() => {
    if (!L || !map.current || !layer.current) return;
    layer.current.clearLayers();
    const pts: [number, number][] = [];
    for (const r of withSpots) {
      const p: [number, number] = [r.spot!.lat, r.spot!.lng];
      pts.push(p);
      const icon = L.divIcon({
        className: "",
        html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center"><div style="background:#0f8b8d;color:#fff;font:600 11px system-ui;padding:2px 6px;border-radius:8px;white-space:nowrap;box-shadow:0 1px 3px #0004">${escapeHtml(r.title)}</div><div style="width:0;height:0;border:5px solid transparent;border-top-color:#0f8b8d"></div></div>`,
        iconSize: [0, 0],
      });
      L.marker(p, { icon, title: r.title }).addTo(layer.current).on("click", () => onOpen(r));
    }
    if (pts.length === 1) map.current.setView(pts[0], 14);
    else if (pts.length > 1) map.current.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [L, key]);

  return (
    <div className="relative isolate z-0 mb-3 overflow-hidden rounded-2xl ring-1 ring-black/5 dark:ring-white/10" style={{ height }}>
      <div ref={box} className="h-full w-full" />
      {!withSpots.length && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[500] mx-auto w-fit rounded-full bg-white/90 px-3 py-1 text-xs text-neutral-600 shadow dark:bg-neutral-900/90 dark:text-neutral-300">
          Add a place and it shows up here
        </div>
      )}
    </div>
  );
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Where a place is and its website, in its details. */
export function SpotField({ r, onPatch, field, near, showCuisine = true }: { r: ReminderDTO; onPatch: (p: Patch) => void; field: string; near: { lat: number; lng: number } | null; showCuisine?: boolean }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<FoundSpot[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(r.url ?? "");
  const [cuisine, setCuisine] = useState(r.cuisine ?? "");
  const search = async () => {
    const term = (q || r.title).trim();
    if (!term) return;
    setBusy(true);
    setFound(await findSpots(term, near).catch(() => []));
    setBusy(false);
  };
  return (
    <div className="space-y-2 text-sm">
      {r.spot ? (
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-medium">📍 {r.spot.name}</div>
            {r.spot.address && <div className="text-xs text-neutral-500">{r.spot.address}</div>}
          </div>
          <button onClick={() => onPatch({ spot: null })} className="text-xs text-neutral-500 hover:underline">Remove</button>
        </div>
      ) : (
        <p className="text-xs text-neutral-500">No location yet. Search to put it on the map.</p>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={r.spot ? "Find a different spot" : `Search for “${r.title}”`} className={`${field} min-w-0 flex-1`} aria-label="Search for a location" />
        <button className="rounded-lg bg-teal-600 px-3 py-1.5 font-medium text-white" disabled={busy}>{busy ? "…" : "Search"}</button>
      </form>
      {found && (
        <ul className="divide-y divide-black/5 rounded-lg ring-1 ring-black/5 dark:divide-white/10 dark:ring-white/10">
          {found.length === 0 && <li className="px-3 py-2 text-xs text-neutral-500">Nothing found. Try adding the city.</li>}
          {found.map((f, i) => (
            <li key={i}>
              <button
                className="w-full px-3 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
                onClick={() => {
                  onPatch({ spot: f.spot, ...(f.website && !r.url ? { url: f.website } : {}), ...(showCuisine && f.cuisine && !r.cuisine ? { cuisine: f.cuisine } : {}) });
                  if (showCuisine && f.cuisine && !r.cuisine) setCuisine(f.cuisine);
                  if (f.website && !r.url) setUrl(f.website);
                  setFound(null);
                  setQ("");
                }}
              >
                <div className="font-medium">{f.spot.name}</div>
                {f.spot.address && <div className="text-xs text-neutral-500">{f.spot.address}</div>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {showCuisine && <label className="block">
        <span className="mb-1 block text-xs font-medium text-neutral-500">Cuisine</span>
        <input
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          onBlur={() => {
            const v = cuisine.trim();
            if ((v || null) !== r.cuisine) onPatch({ cuisine: v || null });
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          list="cuisines"
          placeholder="e.g. Thai"
          className={`${field} w-full`}
        />
        <datalist id="cuisines">
          {CUISINES.map((c) => <option key={c} value={c} />)}
        </datalist>
      </label>}
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-neutral-500">Website</span>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => {
            const v = url.trim();
            const full = v && !/^https?:\/\//.test(v) ? `https://${v}` : v;
            if ((full || null) !== r.url) onPatch({ url: full || null });
          }}
          placeholder="https://"
          inputMode="url"
          className={`${field} w-full`}
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        <a href={directionsUrl(r)} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-teal-50 px-2.5 py-1.5 font-medium text-teal-700 dark:bg-teal-950 dark:text-teal-300">
          Directions ↗
        </a>
        {r.url && (
          <a href={r.url} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-teal-50 px-2.5 py-1.5 font-medium text-teal-700 dark:bg-teal-950 dark:text-teal-300">
            Website ↗
          </a>
        )}
      </div>
    </div>
  );
}
