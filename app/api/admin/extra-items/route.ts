import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { createExtraItem, listExtraItems } from "@/app/lib/extra-items/service";

export async function GET(req: NextRequest) {
  return adminJson(req, "GET /api/admin/extra-items", async () => {
    const sp = req.nextUrl.searchParams;
    return listExtraItems({
      q: sp.get("q") ?? "",
      page: Number(sp.get("page")) || 1,
      limit: Number(sp.get("limit")) || 20,
      archived: sp.get("archived") === "1",
    });
  });
}

export async function POST(req: NextRequest) {
  return adminJson(
    req,
    "POST /api/admin/extra-items",
    async (ctx) => createExtraItem(await readJson(req), ctx),
    201
  );
}
