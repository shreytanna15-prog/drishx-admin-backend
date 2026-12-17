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
  console.error(`FAIL: ${msg}`);
  process.exit(1);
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

  // Find an SV product with at least 2 active variants at the same sell price.
  const listRes = await fetch(
    `${base}/api/admin/catalog/lens-products?family=SV&isActive=true&limit=40&view=grouped`,
    { headers: auth }
  );
  const listBody = await json(listRes);
  if (!listRes.ok) {
    fail(`list products ${listRes.status}: ${listBody.error || listBody.raw}`);
  }

  let productId = null;
  let memberIds = [];
  let sellingPrice = 0;

  for (const row of listBody.items || []) {
    const id = row.id || row.productId;
    if (!id) continue;
    const detailRes = await fetch(
      `${base}/api/admin/catalog/lens-products/${id}`,
      { headers: auth }
    );
    const detailBody = await json(detailRes);
    if (!detailRes.ok) continue;
    const variants = (detailBody.product?.variants || []).filter((v) => v.isActive);
    if (variants.length < 2) continue;
    const price = Number(variants[0].sellingPrice);
    if (!(price > 0)) continue;
    const samePrice = variants.filter(
      (v) => Math.abs(Number(v.sellingPrice) - price) < 0.005
    );
    if (samePrice.length < 2) continue;
    productId = id;
    memberIds = samePrice.slice(0, 2).map((v) => v.id);
    sellingPrice = price;
    break;
  }

  if (!productId) {
    fail(
      "No SV product with ≥2 active same-price variants. Create one in admin, then re-run."
    );
  }
  ok(`product ${productId} members ${memberIds.join(",")}`);

  // Clean any prior group
  await fetch(`${base}/api/admin/catalog/lens-products/${productId}/sku-group`, {
    method: "DELETE",
    headers: auth,
  });

  const putRes = await fetch(
    `${base}/api/admin/catalog/lens-products/${productId}/sku-group`,
    {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({
        name: `${TAG} group`,
        sellingPrice,
        primaryVariantId: memberIds[0],
        memberVariantIds: memberIds,
      }),
    }
  );
  const putBody = await json(putRes);
  if (!putRes.ok) {
    fail(`PUT sku-group ${putRes.status}: ${JSON.stringify(putBody)}`);
  }
  ok("saved draft group");

  const previewRes = await fetch(
    `${base}/api/admin/catalog/lens-products/${productId}/sku-group/preview`,
    { headers: auth }
  );
  const previewBody = await json(previewRes);
  if (!previewRes.ok) {
    fail(`preview ${previewRes.status}: ${JSON.stringify(previewBody)}`);
  }
  ok(`preview cells=${(previewBody.cells || []).length}`);

  const actRes = await fetch(
    `${base}/api/admin/catalog/lens-products/${productId}/sku-group/activate`,
    { method: "POST", headers: auth }
  );
  const actBody = await json(actRes);
  if (!actRes.ok) {
    // Half-group / collision is a valid product state — report clearly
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

  const sph = pickerBody.sphValues?.[0];
  const cyls = pickerBody.allowedCylBySph?.[Number(sph).toFixed(2)] || [];
  const cyl = cyls[0];
  if (sph == null || cyl == null) fail("picker missing sph/cyl options");

  const resolveRes = await fetch(
    `${base}/api/catalog/powers/resolve-selection`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Client": "web" },
      body: JSON.stringify({ productId, sph, cyl }),
    }
  );
  const resolveBody = await json(resolveRes);
  if (!resolveRes.ok) {
    fail(`resolve ${resolveRes.status}: ${JSON.stringify(resolveBody)}`);
  }
  if (!resolveBody.lensProductPowerId) fail("resolve missing lensProductPowerId");
  ok(`resolved leaf ${resolveBody.lensProductPowerId}`);

  const deactRes = await fetch(
    `${base}/api/admin/catalog/lens-products/${productId}/sku-group/deactivate`,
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
    `${base}/api/admin/catalog/lens-products/${productId}/sku-group`,
    { method: "DELETE", headers: auth }
  );
  if (!delRes.ok) fail(`delete ${delRes.status}`);
  ok("deleted group (variants untouched)");

  console.log("PASS: product sku group e2e");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
