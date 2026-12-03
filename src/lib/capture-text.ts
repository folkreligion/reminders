// Pulls the reminder text out of whatever a Shortcut (or script) sends.
// iOS Shortcuts can send JSON, a form, or plain text, and the iPhone
// keyboard capitalizes field names ("Text"), so be forgiving.

const TEXT_KEYS = ["text", "reminder", "input", "body", "message", "title", "content"];

export type Captured = { text: string; notes?: string };

function fromValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(fromValue).filter(Boolean).join(" ");
  if (v && typeof v === "object") return fromObject(v as Record<string, unknown>).text;
  return "";
}

function fromObject(o: Record<string, unknown>): Captured {
  const lower = new Map(Object.entries(o).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const notes = lower.get("notes");
  for (const k of TEXT_KEYS) {
    const t = fromValue(lower.get(k)).trim();
    if (t) return { text: t, notes: typeof notes === "string" ? notes : undefined };
  }
  // Unknown field name: use the first non-empty value that isn't notes.
  for (const [k, v] of lower) {
    if (k === "notes" || k === "token") continue;
    const t = fromValue(v).trim();
    if (t) return { text: t, notes: typeof notes === "string" ? notes : undefined };
  }
  return { text: "" };
}

export function extractCaptureText(raw: string, contentType: string, query: URLSearchParams): Captured {
  const q = query.get("text") ?? query.get("Text");
  if (q?.trim()) return { text: q.trim() };

  const body = raw.trim();
  if (!body) return { text: "" };

  // JSON, whether or not it was labelled as JSON.
  if (contentType.includes("json") || /^[{["]/.test(body)) {
    try {
      const parsed: unknown = JSON.parse(body);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return fromObject(parsed as Record<string, unknown>);
      return { text: fromValue(parsed).trim() };
    } catch {
      // not JSON after all; fall through
    }
  }

  if (contentType.includes("x-www-form-urlencoded")) {
    return fromObject(Object.fromEntries(new URLSearchParams(body)));
  }

  return { text: body };
}
