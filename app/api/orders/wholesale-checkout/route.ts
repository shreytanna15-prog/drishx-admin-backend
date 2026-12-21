import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "../../../lib/session-auth";
import { CartLineType } from "../../../lib/cart-line-type";
import { validateOrderNotes } from "../../../lib/order-notes";
import {
  releaseExpiredReservations,
} from "../../../lib/cart-reservations";
import { prisma } from "../../../lib/prisma";
import {
  assessSelfServeOrderEligibility,
  assessStaffOnBehalfOrderEligibility,
} from "../../../lib/customer-order-eligibility";
import { resolveCheckoutDeliveryServiceId } from "../../../lib/delivery-pack";
import { placeWholesaleCheckoutBatches } from "../../../lib/wholesale-checkout-batch";
import { placeCatalogWholesaleBatch } from "../../../lib/catalog/place-catalog-wholesale-batch";
import { groupCatalogWholesaleRows } from "../../../lib/catalog/wholesale-batch-grouping";
import { CatalogOrderStockError } from "../../../lib/catalog/catalog-order-stock";
import { assertCatalogSelfServeAllowed, assertLegacySelfServeAllowed } from "../../../lib/catalog/catalog-order-feature-flags";
import {
  CatalogLivePolicyError,
  resolveCatalogLiveMode,
} from "../../../lib/catalog/catalog-order-live-policy";
import { buildAuditRequestContext } from "../../../lib/audit";
import { requireStaffPermission } from "../../../lib/staff-access";
import {
  expandWholesaleSpec,
  type WholesaleSpec,
} from "../../../lib/wholesale-cart";

function parseWholesaleSpec(value: unknown): WholesaleSpec | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  return value as WholesaleSpec;
}

// POST /api/orders/wholesale-checkout
// Body: { cartLineKeys?: string[], notes?, checkoutBatchId? }
export async function POST(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) {
    return auth.error;
  }
  const session = auth.session;
  if (session.role === "EMPLOYEE") {
    const gate = await requireStaffPermission(session, "orders.create_on_behalf");
    if ("error" in gate) return gate.error;
  } else if (session.role !== "CUSTOMER" && session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  try {
    void releaseExpiredReservations().catch((error) => {
      console.error("releaseExpiredReservations (async) error:", error);
    });

    const body = await req.json();
    const notesResult = validateOrderNotes(body?.notes);
    if (!notesResult.ok) {
      return NextResponse.json({ error: notesResult.error }, { status: 400 });
    }
    const orderNotes = notesResult.notes;

    const targetCustomerId =
      session.role === "CUSTOMER"
        ? session.userId
        : typeof body?.userId === "string" && body.userId.trim()
          ? body.userId.trim()
          : null;

    if (!targetCustomerId) {
      return NextResponse.json(
        { error: "Customer userId is required." },
        { status: 400 }
      );
    }

    const targetCustomer = await prisma.user.findUnique({
      where: { id: targetCustomerId },
    });
    if (!targetCustomer || targetCustomer.role !== "CUSTOMER") {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }
    const orderGate =
      session.role === "CUSTOMER"
        ? assessSelfServeOrderEligibility(targetCustomer)
        : assessStaffOnBehalfOrderEligibility(targetCustomer);
    if (!orderGate.ok) {
      return NextResponse.json({ error: orderGate.message }, { status: 403 });
    }

    const requestedKeys = Array.isArray(body?.cartLineKeys)
      ? body.cartLineKeys
          .filter((key: unknown) => typeof key === "string" && key.trim())
          .map((key: string) => key.trim())
      : null;

    const wholesaleRows = await prisma.cartReservation.findMany({
      where: {
        userId: targetCustomerId,
        lineType: CartLineType.WHOLESALE,
        ...(requestedKeys?.length ? { cartLineKey: { in: requestedKeys } } : {}),
      },
    });

    if (wholesaleRows.length === 0) {
      return NextResponse.json(
        { error: "No wholesale cart batches found to checkout." },
        { status: 400 }
      );
    }

    const checkoutBatchId =
      typeof body?.checkoutBatchId === "string" && body.checkoutBatchId.trim()
        ? body.checkoutBatchId.trim().slice(0, 64)
        : `batch_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const catalogRows = wholesaleRows.filter((row) => Boolean(row.lensProductPowerId));
    if (catalogRows.length === 0 && session.role !== "ADMIN") {
      return NextResponse.json(
        {
          error: "This wholesale cart uses an old lens reference. Remove it and choose powers from the current catalog matrix.",
          code: "LEGACY_WHOLESALE_UNMAPPED",
        },
        { status: 409 }
      );
    }
    if (catalogRows.length > 0) {
      if (catalogRows.length !== wholesaleRows.length) {
        return NextResponse.json(
          { error: "Legacy and catalog wholesale lines cannot be checked out together. Clear the old wholesale batch and add catalog powers again." },
          { status: 400 }
        );
      }
      try {
        assertCatalogSelfServeAllowed(session.role);
      } catch (error) {
        return NextResponse.json(
          { error: (error as Error).message, code: "CATALOG_SELF_SERVE_DISABLED" },
          { status: 503 }
        );
      }
      let live: boolean;
      try {
        live = resolveCatalogLiveMode(body?.stockMode, session.role, {
          rejectNonLive: true,
        }).live;
      } catch (err) {
        if (err instanceof CatalogLivePolicyError) {
          return NextResponse.json(
            { error: err.message, code: err.code },
            { status: err.status }
          );
        }
        throw err;
      }
      const deliveryServiceId = await resolveCheckoutDeliveryServiceId(body?.deliveryServiceId);
      const powerIds = catalogRows.map((row) => row.lensProductPowerId!);
      const powerProducts = await prisma.lensProductPower.findMany({
        where: { id: { in: powerIds } },
        select: { id: true, lensProductVariant: { select: { productId: true } } },
      });
      const productByPower = new Map(
        powerProducts.map((row) => [row.id, row.lensProductVariant.productId])
      );
      const { groups, failures: groupingFailures } = groupCatalogWholesaleRows(
        catalogRows,
        productByPower
      );
      if (groupingFailures.length > 0) {
        return NextResponse.json(
          {
            error: groupingFailures.map((failure) => failure.message).join("\n"),
            code: "POWER_NOT_FOUND",
          },
          { status: 409 }
        );
      }

      const failures: string[] = [];
      const consumed: string[] = [];
      let firstStatus = 400;
      let firstCode: string | undefined;
      let procurementCount = 0;
      let placedOrders = 0;
      const auditContext = buildAuditRequestContext(req);
      for (const { productId, rows } of groups) {
        try {
          const placed = await placeCatalogWholesaleBatch({
            rows,
            productId,
            customerId: targetCustomerId,
            actorId: session.userId,
            actorRole: session.role,
            live,
            checkoutBatchId,
            redeemPoints: placedOrders === 0 && session.role === "CUSTOMER"
              ? body?.redeemPoints : null,
            deliveryServiceId,
            notes: orderNotes,
            request: auditContext,
          });
          consumed.push(...rows.map((row) => row.cartLineKey));
          procurementCount += placed.procurementCount;
          placedOrders += 1;
        } catch (error) {
          if (error instanceof CatalogOrderStockError) {
            firstStatus = error.status;
            firstCode = error.code;
          }
          failures.push(
            error instanceof Error ? error.message : "Could not place wholesale order."
          );
        }
      }
      if (consumed.length > 0) {
        await prisma.cartReservation.deleteMany({
          where: { userId: targetCustomerId, cartLineKey: { in: consumed } },
        });
      }
      const successCount = consumed.length;
      return NextResponse.json({
        successCount,
        procurementCount,
        lineItemCount: successCount,
        orderCount: placedOrders,
        checkoutBatchId,
        failures,
        ...(failures.length ? { error: failures.join("\n"), code: firstCode } : {}),
      }, { status: failures.length ? (successCount ? 207 : firstStatus) : 200 });
    }

    // D4: the legacy wholesale fallback is retired for new orders (all roles).
    try {
      assertLegacySelfServeAllowed(session.role, "order");
    } catch (legacyErr) {
      return NextResponse.json(
        { error: (legacyErr as Error).message, code: (legacyErr as { code?: string }).code },
        { status: 403 }
      );
    }

    const legacyBatches = [];
    const groupedRows = new Map<string, typeof wholesaleRows>();
    const prepFailures: string[] = [];

    for (const row of wholesaleRows) {
      const spec = parseWholesaleSpec(row.wholesaleSpec);
      if (spec) {
        const expanded = expandWholesaleSpec(spec);
        if (expanded.length === 0) {
          prepFailures.push(`${row.cartLineKey}: no order lines to place.`);
          continue;
        }

        legacyBatches.push({ cartRows: [row], expanded });
        continue;
      }

      if (row.sph === null) {
        prepFailures.push(`${row.cartLineKey}: invalid wholesale cart row.`);
        continue;
      }
      const key = [
        row.lensType,
        row.lensId,
        row.brand ?? "",
        row.item ?? "",
        row.coating ?? "",
        row.lensTypeLabel ?? "",
      ].join(":");
      const rows = groupedRows.get(key) ?? [];
      rows.push(row);
      groupedRows.set(key, rows);
    }

    const batches = [
      ...legacyBatches,
      ...[...groupedRows.values()].map((cartRows) => ({ cartRows, expanded: null })),
    ];

    const customer = await prisma.user.findUnique({
      where: { id: targetCustomerId },
      select: { name: true, email: true },
    });
    const customerLabel =
      customer?.name?.trim() || customer?.email || "A customer";

    const result = await placeWholesaleCheckoutBatches(batches, {
      actingUserId: session.userId,
      actingRole: session.role,
      resolvedUserId: targetCustomerId,
      checkoutBatchId,
      orderNotes,
      customerLabel,
      redeemPoints: session.role === "CUSTOMER" ? body?.redeemPoints : null,
      deliveryServiceId: await resolveCheckoutDeliveryServiceId(body?.deliveryServiceId).catch(() => {
        throw new Error("Selected delivery service is not available.");
      }),
    });

    const failures = [...prepFailures, ...result.failures];

    if (result.consumedCartLineKeys.length > 0) {
      await prisma.cartReservation.deleteMany({
        where: {
          userId: targetCustomerId,
          cartLineKey: { in: result.consumedCartLineKeys },
        },
      });
    }

    if (failures.length === 0) {
      return NextResponse.json({
        successCount: result.successCount,
        procurementCount: result.procurementCount,
        lineItemCount: result.lineItemCount,
        checkoutBatchId,
        message: `Successfully placed ${result.successCount} order(s).`,
      });
    }

    return NextResponse.json(
      {
        successCount: result.successCount,
        procurementCount: result.procurementCount,
        lineItemCount: result.lineItemCount,
        checkoutBatchId,
        failures,
        error:
          result.successCount > 0
            ? `${result.successCount} order(s) placed. Some lines failed.`
            : failures.join("\n"),
      },
      { status: result.successCount > 0 ? 207 : 400 }
    );
  } catch (error) {
    console.error("POST /api/orders/wholesale-checkout error:", error);
    const message = error instanceof Error ? error.message : "Internal Server Error";
    if (message.includes("loyalty") || message.includes("X Points") || message.includes("redeem")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
