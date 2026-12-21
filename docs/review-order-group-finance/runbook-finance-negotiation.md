# Runbook — Finance negotiation

**Applies to:** admin negotiated pricing on catalog retail lines (Finance V1, items I-04…I-13).

## Flags
| Env | Default | Meaning |
|---|---|---|
| `ADMIN_ORDER_NEGOTIATE` | **ON (1)** | Negotiation is always working (D3). `0` is an emergency rollback only — no UI toggle exists. Requires restart. |

## Normal use
1. Admin → Create order → Shop browse → add a catalog line.
2. Edit **Unit / pair (final after tier)**, **Extra discount (₹)** or **(%)**. Amount wins if both are set; the UI clears the other.
3. Any negotiated line requires a **reason** (max 300 chars).
4. A below-cost line shows a red warning and needs the **"I understand…"** confirmation.
5. Quote must be fresh before Place is enabled.

## Money rules (D1 Option A)
- Tier is computed on the **list** gross; the unit price you see defaults to list-after-tier.
- Your override is the final charged pair price; the extra discount comes off that.
- Invoices for v2 orders (`Order.pricingModelVersion = 2`) do **not** subtract tier again. Older orders keep old math.

## Corrections
- A negotiated order cannot be re-priced from the generic order editor (`409`).
- Use the invoice-gated correction workflow (Finance → invoice) instead.

## Rollback
1. Set `ADMIN_ORDER_NEGOTIATE=0` on the server and restart.
2. Effect: negotiation editors hidden, quote/place with negotiation fields return `503 NEGOTIATION_DISABLED`.
3. Existing negotiated orders and invoices are untouched and stay readable.
4. Revert to unset/`1` when fixed.

## Audit
Every negotiated order writes `ORDER_CREATED` with: list price, unit price, tier code/amount, negotiated amount/percent, reason, below-cost flag, group id/label.
