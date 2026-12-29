import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { deleteExtraItem, getExtraItem, updateExtraItem } from "@/app/lib/extra-items/service";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  return adminJson(req, "GET /api/admin/extra-items/[id]", async () => getExtraItem((await params).id));
}

export async function PUT(req: NextRequest, { params }: Params) {
  return adminJson(req, "PUT /api/admin/extra-items/[id]", async (ctx) =>
    updateExtraItem((await params).id, await readJson(req), ctx)
  );
}

export async function DELETE(req: NextRequest, { params }: Params) {
  return adminJson(req, "DELETE /api/admin/extra-items/[id]", async (ctx) =>
    deleteExtraItem((await params).id, ctx)
  );
}
