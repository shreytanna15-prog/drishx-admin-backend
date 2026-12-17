/**
 * Activate validation for ProductSkuGroup.
 */

import {
  buildSkuGroupCellIndex,
  type SkuGroupCollision,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";

const MONEY_EPS = 0.005;

export type ActivateMemberInput = SkuGroupMemberBounds & {
  productId: string;
  isActive: boolean;
  sellingPrice: number;
  purchasePrice?: number;
  additionId?: string | null;
  eye?: string | null;
};

export type ActivateGroupInput = {
  productId: string;
  sellingPrice: number;
  primaryVariantId: string | null | undefined;
  members: ActivateMemberInput[];
  /** All active variants on the product (for half-group check). */
  activeProductVariantIds: string[];
};

export type ActivateFailure = {
  code: string;
  message: string;
};

export type ActivateResult =
  | { ok: true; collisions: [] }
  | {
      ok: false;
      failures: ActivateFailure[];
      collisions: SkuGroupCollision[];
    };

function moneyEq(a: number, b: number): boolean {
  return Math.abs(a - b) < MONEY_EPS;
}

export function assertGroupActivatable(
  input: ActivateGroupInput
): ActivateResult {
  const failures: ActivateFailure[] = [];
  const members = input.members;

  if (members.length < 2) {
    failures.push({
      code: "MIN_MEMBERS",
      message: "Activate requires at least 2 member SKUs.",
    });
  }

  if (!(input.sellingPrice > 0)) {
    failures.push({
      code: "GROUP_PRICE",
      message: "Group selling price must be greater than zero.",
    });
  }

  const memberIds = new Set(members.map((m) => m.variantId));
  if (!input.primaryVariantId || !memberIds.has(input.primaryVariantId)) {
    failures.push({
      code: "PRIMARY",
      message: "Primary variant must be one of the group members.",
    });
  }

  for (const m of members) {
    if (m.productId !== input.productId) {
      failures.push({
        code: "WRONG_PRODUCT",
        message: `SKU ${m.skuCode ?? m.variantId} belongs to another product.`,
      });
    }
    if (!m.isActive) {
      failures.push({
        code: "INACTIVE_MEMBER",
        message: `SKU ${m.skuCode ?? m.variantId} is inactive.`,
      });
    }
    if (!moneyEq(m.sellingPrice, input.sellingPrice)) {
      failures.push({
        code: "PRICE_MISMATCH",
        message: `Selling price mismatch: SKU ${m.skuCode ?? m.variantId} has ${m.sellingPrice.toFixed(2)}, group has ${input.sellingPrice.toFixed(2)}.`,
      });
    }
  }

  // Half-grouped: every active shop variant must be a member
  for (const vid of input.activeProductVariantIds) {
    if (!memberIds.has(vid)) {
      failures.push({
        code: "HALF_GROUPED",
        message:
          "Every active variant on this product must be in the group (or set outsiders inactive).",
      });
      break;
    }
  }

  // Progressive ADD/eye differ across members → block V1
  const adds = new Set(
    members.map((m) => m.additionId ?? "NA")
  );
  const eyes = new Set(members.map((m) => m.eye ?? "NA"));
  if (adds.size > 1 || eyes.size > 1) {
    failures.push({
      code: "ADD_EYE",
      message:
        "V1 groups cannot mix different ADD or eye values across members.",
    });
  }

  const index = buildSkuGroupCellIndex(members);
  if (index.collisions.length > 0) {
    for (const c of index.collisions.slice(0, 8)) {
      failures.push({
        code: "COLLISION",
        message: `Collision at SPH ${c.sph.toFixed(2)} / CYL ${c.cyl.toFixed(2)} between ${c.skuCodes.join(" and ")}.`,
      });
    }
  }

  if (failures.length > 0) {
    return { ok: false, failures, collisions: index.collisions };
  }
  return { ok: true, collisions: [] };
}
