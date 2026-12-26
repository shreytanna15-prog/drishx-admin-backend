/**
 * Opt-in HTTP E2E for Product SKU grouping (admin CRUD + public picker/resolve).
 *
 * Required env:
 *   E2E_BASE_URL=http://localhost:3000
 *   E2E_ADMIN_EMAIL=...
 *   E2E_ADMIN_PASSWORD=...
 *
 * Run:
 *   npm run test:sku-group-e2e
 */

const base = (process.env.E2E_BASE_URL || "").replace(/\/$/, "");
const email = process.env.E2E_ADMIN_EMAIL || "";
const password = process.env.E2E_ADMIN_PASSWORD || "";
const TAG = `SKU-E2E-${Date.now().toString(36)}`;

function fail(msg) {
  throw new Error(msg);
}

function ok(msg) {
  console.log(`OK: ${msg}`);
}

async function json(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function cardKey(variant) {
  return `${variant.powerRangeId}|${variant.axisId || "none"}`;
}

async function cleanupGroup(auth, groupId) {
  if (!groupId) return;
  await fetch(`${base}/api/admin/catalog/sku-groups/${groupId}/deactivate`, {
    method: "POST",
    headers: auth,
  });
  await fetch(`${base}/api/admin/catalog/sku-groups/${groupId}`, {
    method: "DELETE",
    headers: auth,
  });
}

async function main() {
  if (!base || !email || !password) {
    console.log(
      "SKIP: set E2E_BASE_URL, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD to run SKU group HTTP E2E."
    );
    process.exit(0);
  }

  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Client": "web" },
    body: JSON.stringify({ email, password }),
  });
  const loginBody = await json(loginRes);
  if (!loginRes.ok) {
    fail(`login ${loginRes.status}: ${loginBody.error || loginBody.raw}`);
  }
  const token = loginBody.accessToken || loginBody.token;
  if (!token) fail("login response missing accessToken");
  ok("admin login");

  const auth = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "X-Client": "web",
  };

  const listRes = await fetch(
    `${base}/api/admin/catalog/lens-products?isActive=true&limit=80&view=grouped`,
    { headers: auth }
  );
  const listBody = await json(listRes);
  if (!listRes.ok) {
    fail(`list products ${listRes.status}: ${listBody.error || listBody.raw}`);
  }

  let productId = null;
  let memberIds = [];
  let sellingPrice = 0;
  let matrixLeaves = {};
  let variantsById = new Map();

  for (const row of listBody.items || []) {
    const id = row.id || row.productId;
    if (!id || id === "cmxhlhakc000007ku942r6jal") continue;
    const detailRes = await fetch(
      `${base}/api/admin/catalog/lens-products/${id}`,
      { headers: auth }
    );
    const detailBody = await json(detailRes);
    if (!detailRes.ok) continue;
    const variants = (detailBody.product?.variants || []).filter((v) => v.isActive);
    if (variants.length < 2) continue;
    const groupsRes = await fetch(
      `${base}/api/admin/catalog/lens-products/${id}/sku-groups`,
      { headers: auth }
    );
    const groupsBody = await json(groupsRes);
    if (groupsRes.ok && Array.isArray(groupsBody.groups) && groupsBody.groups.length > 0) {
      continue;
    }
    const priced = variants.filter((v) => Number(v.sellingPrice) > 0);
    if (priced.length < 2) continue;
    const matrixRes = await fetch(
      `${base}/api/admin/catalog/lens-products/${id}/matrix`,
      { headers: auth }
    );
    const matrixBody = await json(matrixRes);
    const leaves =
      matrixRes.ok && matrixBody.leaves && typeof matrixBody.leaves === "object"
        ? matrixBody.leaves
        : {};
    const leafVariantIds = new Set(
      Object.values(leaves).map((leaf) => leaf.variantId).filter(Boolean)
    );
    const cardsByPrice = new Map();
    for (const v of priced) {
      const priceKey = Number(v.sellingPrice).toFixed(2);
      if (!cardsByPrice.has(priceKey)) cardsByPrice.set(priceKey, new Map());
      const byCard = cardsByPrice.get(priceKey);
      const key = cardKey(v);
      const existing = byCard.get(key);
      if (!existing) {
        byCard.set(key, {
          variant: v,
          hasLeaf: leafVariantIds.has(v.id),
        });
      } else if (leafVariantIds.has(v.id)) {
        existing.hasLeaf = true;
        existing.variant = v;
      }
    }
    let picked = null;
    for (const [priceKey, byCard] of cardsByPrice) {
      const withLeaf = [...byCard.values()].filter((card) => card.hasLeaf);
      const cards = withLeaf.length >= 2 ? withLeaf : [...byCard.values()];
      if (cards.length >= 2 && (leafVariantIds.size === 0 || withLeaf.length >= 2)) {
        picked = { price: Number(priceKey), cards };
        break;
      }
    }
    if (!picked) continue;
    productId = id;
    memberIds = picked.cards.slice(0, 2).map((card) => card.variant.id);
    sellingPrice = picked.price;
    matrixLeaves = leaves;
    variantsById = new Map(variants.map((v) => [v.id, v]));
    break;
  }

  if (!productId) {
    fail(
      "No product with ≥2 priced range×axis cards and no existing group. Create one in admin, then re-run."
    );
  }
  ok(`product ${productId} members ${memberIds.join(",")}`);

  let groupId = null;
  try {
    const createRes = await fetch(
      `${base}/api/admin/catalog/lens-products/${productId}/sku-groups`,
      {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          name: `${TAG} group`,
          sellingPrice,
          primaryVariantId: memberIds[0],
          memberVariantIds: memberIds,
        }),
      }
    );
    const createBody = await json(createRes);
    if (!createRes.ok) {
      fail(`POST sku-groups ${createRes.status}: ${JSON.stringify(createBody)}`);
    }
    groupId = createBody.group?.id;
    if (!groupId) fail("create response missing group.id");
    ok("saved draft group");

    const previewRes = await fetch(
      `${base}/api/admin/catalog/sku-groups/${groupId}/preview`,
      { headers: auth }
    );
    const previewBody = await json(previewRes);
    if (!previewRes.ok) {
      fail(`preview ${previewRes.status}: ${JSON.stringify(previewBody)}`);
    }
    ok(`preview cells=${(previewBody.cells || []).length}`);

    const actRes = await fetch(
      `${base}/api/admin/catalog/sku-groups/${groupId}/activate`,
      { method: "POST", headers: auth }
    );
    const actBody = await json(actRes);
    if (!actRes.ok) {
      fail(
        `activate ${actRes.status}: ${(actBody.messages || [actBody.error]).join("; ")}`
      );
    }
    ok("activated");

    const pickerRes = await fetch(
      `${base}/api/storefront/products/${productId}/power-picker`,
      { headers: { "X-Client": "web" } }
    );
    const pickerBody = await json(pickerRes);
    if (!pickerRes.ok) fail(`picker ${pickerRes.status}`);
    if (pickerBody.mode !== "grouped") {
      fail(`expected grouped picker, got ${pickerBody.mode}`);
    }
    ok("public picker is grouped");

    const groupRes = await fetch(
      `${base}/api/admin/catalog/sku-groups/${groupId}`,
      { headers: auth }
    );
    const groupBody = await json(groupRes);
    if (!groupRes.ok) fail(`GET sku-group ${groupRes.status}`);
    const memberVariantIds = new Set(
      (groupBody.group?.members || []).map((member) => member.variantId)
    );
    const leaf = Object.values(matrixLeaves).find((row) =>
      memberVariantIds.has(row.variantId)
    );
    if (!leaf) fail("grouped members have no catalog power leaf to resolve");
    const leafVariant = variantsById.get(leaf.variantId);
    const resolveBodyPayload = {
      productId,
      sph: leaf.sph,
      cyl: leaf.cyl,
    };
    if (leafVariant?.axis != null) resolveBodyPayload.axis = leafVariant.axis;
    const addition = leafVariant?.addition?.value;
    if (addition != null) resolveBodyPayload.addition = addition;
    if (leafVariant?.eye) resolveBodyPayload.eye = leafVariant.eye;

    const resolveRes = await fetch(
      `${base}/api/catalog/powers/resolve-selection`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Client": "web" },
        body: JSON.stringify(resolveBodyPayload),
      }
    );
    const resolveBody = await json(resolveRes);
    if (!resolveRes.ok) {
      fail(`resolve ${resolveRes.status}: ${JSON.stringify(resolveBody)}`);
    }
    if (!resolveBody.lensProductPowerId) fail("resolve missing lensProductPowerId");
    ok(`resolved leaf ${resolveBody.lensProductPowerId}`);

    const deactRes = await fetch(
      `${base}/api/admin/catalog/sku-groups/${groupId}/deactivate`,
      { method: "POST", headers: auth }
    );
    if (!deactRes.ok) fail(`deactivate ${deactRes.status}`);
    ok("deactivated");

    const picker2 = await json(
      await fetch(`${base}/api/storefront/products/${productId}/power-picker`, {
        headers: { "X-Client": "web" },
      })
    );
    if (picker2.mode !== "legacy_list") {
      fail(`expected legacy after deactivate, got ${picker2.mode}`);
    }
    ok("picker falls back to legacy when inactive");

    const delRes = await fetch(
      `${base}/api/admin/catalog/sku-groups/${groupId}`,
      { method: "DELETE", headers: auth }
    );
    if (!delRes.ok) fail(`delete ${delRes.status}`);
    groupId = null;
    ok("deleted group (variants untouched)");

    console.log("PASS: product sku group e2e");
  } finally {
    await cleanupGroup(auth, groupId);
  }
}

main().catch((err) => {
  console.error(`FAIL: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
