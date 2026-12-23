import {
  parseContactPayload,
  sendContactInquiryEmail,
} from "@/app/lib/contact/contact-email";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://drishx.com",
  "https://www.drishx.com",
  "https://service-drishx.vercel.app",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:3010",
  "http://127.0.0.1:3010",
];

function getCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin")?.trim() || "";
  const extra = (process.env.CONTACT_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
  const allowOrigin = allowed.has(origin) ? origin : DEFAULT_ALLOWED_ORIGINS[0]!;

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

export async function OPTIONS(request: Request) {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

export async function POST(request: Request) {
  const corsHeaders = getCorsHeaders(request);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid request body." },
      { status: 400, headers: corsHeaders }
    );
  }

  const parsed = parseContactPayload(body);
  if (!parsed.ok) {
    return Response.json(
      { error: parsed.error },
      { status: 400, headers: corsHeaders }
    );
  }

  // Honeypot triggered: silently succeed without calling Resend.
  if (parsed.isBot) {
    return Response.json({ ok: true }, { headers: corsHeaders });
  }

  const result = await sendContactInquiryEmail(parsed.data);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status, headers: corsHeaders }
    );
  }

  return Response.json({ ok: true }, { headers: corsHeaders });
}
