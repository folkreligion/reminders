import { handler, HttpError } from "@/lib/auth";
import { userByToken } from "@/lib/capture";
import { createFromText } from "@/lib/reminders";

/**
 * Inbound email webhook (Postmark's inbound JSON format).
 *
 * Mail sent to  <your-postmark-inbound>+<token>@inbound.postmarkapp.com
 * becomes a reminder. Texting that address from your phone works too:
 * carriers deliver SMS to email, sometimes as a .txt attachment.
 */
type Address = { Email?: string; MailboxHash?: string };
type PostmarkInbound = {
  MailboxHash?: string;
  OriginalRecipient?: string;
  ToFull?: Address[];
  CcFull?: Address[];
  Subject?: string;
  TextBody?: string;
  StrippedTextReply?: string;
  Attachments?: { Name?: string; ContentType?: string; Content?: string }[];
};

function tokensFrom(msg: PostmarkInbound): string[] {
  const out = new Set<string>();
  if (msg.MailboxHash) out.add(msg.MailboxHash);
  const addrs = [...(msg.ToFull ?? []), ...(msg.CcFull ?? [])];
  for (const a of addrs) {
    if (a.MailboxHash) out.add(a.MailboxHash);
    const local = a.Email?.split("@")[0] ?? "";
    if (local.includes("+")) out.add(local.split("+").pop()!);
    else if (local) out.add(local); // custom domain: <token>@in.yourdomain.com
  }
  const orig = msg.OriginalRecipient?.split("@")[0];
  if (orig?.includes("+")) out.add(orig.split("+").pop()!);
  return [...out];
}

function cleanBody(s: string): string {
  const lines: string[] = [];
  for (const line of s.replace(/\r/g, "").split("\n")) {
    if (/^On .+wrote:$/.test(line.trim())) break; // start of quoted reply
    if (/^-- ?$/.test(line)) break; // signature
    if (/^(Sent from my|Get Outlook for)/i.test(line.trim())) break;
    if (line.startsWith(">")) continue;
    lines.push(line);
  }
  return lines.join("\n").trim();
}

function attachmentText(msg: PostmarkInbound): string {
  for (const a of msg.Attachments ?? []) {
    if (a.ContentType?.startsWith("text/plain") && a.Content) {
      return Buffer.from(a.Content, "base64").toString("utf8");
    }
  }
  return "";
}

export const POST = handler(async (req: Request) => {
  const key = process.env.INBOUND_WEBHOOK_KEY;
  if (key && new URL(req.url).searchParams.get("key") !== key) throw new HttpError(401, "Bad key");

  const msg = (await req.json().catch(() => null)) as PostmarkInbound | null;
  if (!msg) throw new HttpError(400, "Expected JSON");

  let user = null;
  for (const t of tokensFrom(msg)) if ((user = await userByToken(t))) break;
  // Return 200 so the email service doesn't retry mail sent to a wrong address.
  if (!user) return Response.json({ ok: false, error: "Unknown address" });

  const subject = (msg.Subject ?? "").replace(/^\s*(re|fwd?|fw):\s*/i, "").trim();
  const body = cleanBody(msg.StrippedTextReply || msg.TextBody || "") || cleanBody(attachmentText(msg));

  // A subject means a regular email: subject is the reminder, body the notes.
  // No subject (typical for a text message): first line of the body is the reminder.
  let text: string;
  let notes = "";
  if (subject) {
    text = subject;
    notes = body;
  } else {
    const [first, ...rest] = body.split("\n");
    text = first ?? "";
    notes = rest.join("\n").trim();
  }
  text = text.trim();
  if (!text) return Response.json({ ok: false, error: "Empty message" });

  const r = await createFromText(user, text, { source: "email", notes });
  return Response.json({ ok: true, id: r.id });
});
