import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { adjustExtraItemStock } from "@/app/lib/extra-items/service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return adminJson(req, "POST /api/admin/extra-items/[id]/stock", async (ctx) =>
    adjustExtraItemStock((await params).id, await readJson(req), ctx)
  );
}
