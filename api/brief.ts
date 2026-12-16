import { createHash, randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";

type BriefPayload = Record<string, unknown>;

type VercelRequest = {
  method?: string;
  body?: unknown;
  query: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
};

type VercelResponse = {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
  end: () => void;
  setHeader: (name: string, value: string) => void;
};

const ALLOWED_FIELDS = [
  "business_name",
  "service_type",
  "city",
  "service_areas",
  "address",
  "hours",
  "whatsapp",
  "primary_cta",
  "phone",
  "email",
  "socials",
  "services",
  "not_offered",
  "same_day",
  "headline",
  "support_copy",
  "cta_label",
  "reasons",
  "has_logo",
  "brand_colors",
  "look",
  "avoid",
  "real_photos",
  "use_maps_photos",
  "other_files",
  "faq",
  "google_rating",
  "testimonials",
  "experience",
  "sample_feedback",
  "special_requests",
  "notes",
  "contact_name",
  "call_window",
  "target_date",
] as const;

function pickPayload(body: BriefPayload): BriefPayload {
  const out: BriefPayload = {};
  for (const key of ALLOWED_FIELDS) {
    if (body[key] !== undefined && body[key] !== null) {
      out[key] = body[key];
    }
  }
  return out;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function ipHash(req: VercelRequest): string | null {
  const raw =
    (typeof req.headers["x-forwarded-for"] === "string"
      ? req.headers["x-forwarded-for"].split(",")[0]
      : null) ||
    req.socket?.remoteAddress ||
    null;
  if (!raw) return null;
  return createHash("sha256").update(raw.trim()).digest("hex").slice(0, 32);
}

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("missing_database_url");
  return neon(url);
}

async function briefInsert(row: {
  business_name: string | null;
  whatsapp: string | null;
  contact_name: string | null;
  city: string | null;
  payload: BriefPayload;
  source: string;
  user_agent: string | null;
  ip_hash: string | null;
}) {
  const sql = getSql();
  const id = randomUUID();
  const rows = await sql`
    INSERT INTO lp_briefs (
      id, business_name, whatsapp, contact_name, city, payload, source, user_agent, ip_hash
    ) VALUES (
      ${id},
      ${row.business_name},
      ${row.whatsapp},
      ${row.contact_name},
      ${row.city},
      ${row.payload},
      ${row.source},
      ${row.user_agent},
      ${row.ip_hash}
    )
    RETURNING id
  `;
  return rows[0]?.id as string | undefined;
}

async function briefList(limit = 50) {
  const sql = getSql();
  return sql`
    SELECT id, created_at, business_name, whatsapp, contact_name, city, payload
    FROM lp_briefs
    ORDER BY created_at DESC
    LIMIT ${limit}
  `;
}

function readAdminToken(req: VercelRequest): string | null {
  const header = req.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }
  if (typeof req.query.token === "string") return req.query.token;
  return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "https://jorgesarricolea.com");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method === "GET") {
    const expected = process.env.BRIEF_ADMIN_TOKEN;
    const provided = readAdminToken(req);
    if (!expected || !provided || provided !== expected) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    try {
      const rows = await briefList();
      return res.status(200).json({ ok: true, briefs: rows });
    } catch (err) {
      const message = err instanceof Error ? err.message : "list_failed";
      return res.status(500).json({ ok: false, error: message });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  const body = (typeof req.body === "object" && req.body ? req.body : {}) as BriefPayload;

  // Honeypot — bots fill this; humans never see it.
  if (text(body.company_website)) {
    return res.status(200).json({ ok: true });
  }

  const payload = pickPayload(body);
  const businessName = text(payload.business_name);
  const whatsapp = text(payload.whatsapp);

  if (!businessName && !whatsapp) {
    return res.status(400).json({
      ok: false,
      error: "business_name_or_whatsapp_required",
    });
  }

  try {
    const id = await briefInsert({
      business_name: businessName,
      whatsapp,
      contact_name: text(payload.contact_name),
      city: text(payload.city),
      payload,
      source: "web",
      user_agent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
      ip_hash: ipHash(req),
    });

    return res.status(201).json({ ok: true, id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "save_failed";
    return res.status(500).json({ ok: false, error: message });
  }
}
