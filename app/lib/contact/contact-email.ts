import { Resend } from "resend";

export interface ContactPayload {
  name: string;
  email: string;
  shopName: string;
  message: string;
  source?: string;
}

export type ParseContactResult =
  | { ok: true; isBot: true }
  | { ok: true; isBot: false; data: ContactPayload }
  | { ok: false; error: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseContactPayload(raw: unknown): ParseContactResult {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Invalid request payload." };
  }

  const record = raw as Record<string, unknown>;

  // Honeypot field: bots often fill hidden fields automatically.
  if (asTrimmedString(record.website).length > 0) {
    return { ok: true, isBot: true };
  }

  const name = asTrimmedString(record.name);
  const email = asTrimmedString(record.email).toLowerCase();
  const shopName = asTrimmedString(record.shopName);
  const message = asTrimmedString(record.message);
  const source = asTrimmedString(record.source) || "DrishX Landing Page";

  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: "Please enter your name (2–120 characters)." };
  }
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  if (shopName.length > 160) {
    return { ok: false, error: "Shop name must be 160 characters or fewer." };
  }
  if (message.length < 10 || message.length > 3000) {
    return { ok: false, error: "Please enter a message (10–3000 characters)." };
  }

  return {
    ok: true,
    isBot: false,
    data: { name, email, shopName, message, source },
  };
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildContactEmail(data: ContactPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const sourceLabel = data.shopName || data.name;
  const subject = `[DrishX Inquiry] ${sourceLabel}`;

  const textLines = [
    `New inquiry from ${data.source || "DrishX Landing Page"}`,
    "",
    `Name: ${data.name}`,
    `Email: ${data.email}`,
    `Shop Name: ${data.shopName || "—"}`,
    "",
    "Message:",
    data.message,
  ];

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0B0F14; line-height: 1.5; max-width: 600px;">
      <h2 style="margin: 0 0 16px; font-size: 18px;">New DrishX Inquiry</h2>
      <table style="border-collapse: collapse; width: 100%; margin-bottom: 16px;">
        <tr>
          <td style="padding: 6px 12px 6px 0; font-weight: 600; width: 110px;">Source</td>
          <td style="padding: 6px 0;">${escapeHtml(data.source || "DrishX Landing Page")}</td>
        </tr>
        <tr>
          <td style="padding: 6px 12px 6px 0; font-weight: 600;">Name</td>
          <td style="padding: 6px 0;">${escapeHtml(data.name)}</td>
        </tr>
        <tr>
          <td style="padding: 6px 12px 6px 0; font-weight: 600;">Email</td>
          <td style="padding: 6px 0;"><a href="mailto:${escapeHtml(data.email)}">${escapeHtml(data.email)}</a></td>
        </tr>
        <tr>
          <td style="padding: 6px 12px 6px 0; font-weight: 600;">Shop Name</td>
          <td style="padding: 6px 0;">${escapeHtml(data.shopName || "—")}</td>
        </tr>
      </table>
      <div style="padding: 12px 14px; background: #F5F7FA; border-radius: 8px; white-space: pre-wrap;">${escapeHtml(data.message)}</div>
    </div>
  `.trim();

  return { subject, text: textLines.join("\n"), html };
}

export async function sendContactInquiryEmail(
  data: ContactPayload
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const apiKey =
    process.env.RESEND_API_KEY?.trim() ||
    process.env.EMAIL_OTP_API_KEY?.trim();
  const from = process.env.CONTACT_FROM_EMAIL?.trim();
  const to = process.env.CONTACT_TO_EMAIL?.trim() || "contact@drishx.com";

  if (!apiKey || !from) {
    console.error("[contact] Missing RESEND_API_KEY/EMAIL_OTP_API_KEY or CONTACT_FROM_EMAIL");
    return {
      ok: false,
      status: 503,
      error:
        "Contact service is not configured yet. Please email contact@drishx.com directly.",
    };
  }

  const resend = new Resend(apiKey);
  const { subject, text, html } = buildContactEmail(data);

  const { error } = await resend.emails.send({
    from,
    to: [to],
    replyTo: data.email,
    subject,
    text,
    html,
  });

  if (error) {
    console.error("[contact] Resend error:", error);
    return {
      ok: false,
      status: 502,
      error:
        "Unable to send your message right now. Please try again or email us directly.",
    };
  }

  return { ok: true };
}
