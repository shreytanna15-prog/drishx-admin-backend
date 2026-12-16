# Staging ACCEPTANCE run — 2026-12-16

**Checklist source:** [ACCEPTANCE-EDGE-CASES.md](./ACCEPTANCE-EDGE-CASES.md)  
**Rule:** Do not mark Gate 3 green until interactive rows below are checked on staging with real catalog data.

---

## Artifacts already satisfied (Gate 3 partial)

| Item | Evidence |
|------|----------|
| Wholesale compare map committed | [WHOLESALE-LEGACY-MAP.md](./WHOLESALE-LEGACY-MAP.md) + `scripts/compare-wholesale-legacy-to-catalog.ts` |
| Mobile baseline SHA recorded | [PHASE-C-SHOP-PARITY.md](./PHASE-C-SHOP-PARITY.md) → `a0ff572d084bd89e2f30b1295a395bc0e9ea1bbd` |
| Gate 2 automated tests | `catalog-order-live-policy`, `catalog-order-reservation-core`, `catalog-order-feature-flags`, `order-catalog-display`, `alternate-power-catalog-identity`, `catalog-order-cancel-wiring` (21 passing) |
| Rollback flag unit proof | `CATALOG_SELF_SERVE_ORDERS=0` → `CATALOG_SELF_SERVE_DISABLED` for CUSTOMER; ADMIN still allowed |

---

## Interactive staging (pending human QA)

Copy checkboxes from ACCEPTANCE as you run. Leave unchecked until verified on staging.

### Surfaces
- [ ] Web customer shop + cart + checkout  
- [ ] Web employee on-behalf catalog  
- [ ] Web wholesale matrix (cutover families)  
- [ ] Mobile shop (restored UI) + cart + place  
- [ ] Mobile wholesale catalog path (not legacy `product-order` for SV/KT/V2)  
- [ ] Admin create: browse→detail→cart→place (2+ tabs); freeze bubble UI-only  
- [ ] Alternate power: pure catalog NA → suggest → accept → fulfilment restart  
- [ ] Cancel catalog order: stock restore; invoice gate still blocks when required  
- [ ] `CATALOG_SELF_SERVE_ORDERS=0` smoke: new customer catalog write blocked; existing orders intact  

### Sections (tick when full section green on staging)
- [ ] §A Identity & dual-read  
- [ ] §B Stock & LIVE / NON_LIVE  
- [ ] §C Cart & checkout  
- [ ] §D Shop / mobile buy  
- [ ] §E Admin create + tabs  
- [ ] §F Wholesale  
- [ ] §G–J Cancel / procurement / pack / satellites (as listed in ACCEPTANCE)  

---

## Sign-off

| Role | Name | Date | Result |
|------|------|------|--------|
| Engineer | | | |
| QA | | | |

**Gate 3 status:** PENDING interactive run (artifacts ready).
