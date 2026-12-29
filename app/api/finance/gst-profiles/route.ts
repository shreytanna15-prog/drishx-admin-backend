import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { createGstProfile, listGstProfiles } from "@/app/lib/finance/gst-profiles";

export async function GET(req: NextRequest) {
  return adminJson(req, "GET /api/finance/gst-profiles", async () => ({
    items: await listGstProfiles(),
  }));
}

export async function POST(req: NextRequest) {
  return adminJson(
    req,
    "POST /api/finance/gst-profiles",
    async (ctx) => createGstProfile(await readJson(req), ctx),
    201
  );
}
