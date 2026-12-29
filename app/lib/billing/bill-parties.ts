import type { CompanyFinanceSettings, User } from "@prisma/client";
import { resolvePlaceOfSupply, stateFromCode } from "@/app/lib/finance/place-of-supply";
import type { BillCompany, BillParty } from "./bill-types";

function join(parts: Array<string | null | undefined>) {
  return parts.map((p) => p?.trim()).filter(Boolean).join(", ");
}

export function companyParty(s: CompanyFinanceSettings): BillCompany {
  return {
    name: s.legalName,
    tradeName: s.tradeName ?? "",
    gstin: s.gstin ?? "",
    address: join([s.addressLine1, s.addressLine2, s.city, s.state, s.pincode]),
    phone: s.phone ?? "",
    email: s.email ?? "",
  };
}

export function customerParty(u: User): BillParty {
  const billing = join([u.billingAddress, u.billingCity, u.billingState, u.billingPincode]);
  const business = u.businessAddress?.trim()
    ? join([u.businessAddress, u.city, u.state, u.pincode])
    : join([u.addressLine1, u.addressLine2, u.city, u.state, u.pincode]);
  return {
    name: u.billingLegalName || u.legalBusinessName || u.businessName || u.name || u.email,
    gstin: u.gstNumber ?? "",
    address: u.billingAddress?.trim() ? billing : business,
    phone: u.mobileNumber || u.shopPhoneNumber || "",
    email: u.businessEmail || u.email,
  };
}

export function bankDetailsText(s: CompanyFinanceSettings): string {
  return [
    s.bankAccountName && `Account name: ${s.bankAccountName}`,
    s.bankName && `Bank: ${s.bankName}`,
    s.bankAccountNumber && `A/c no: ${s.bankAccountNumber}`,
    s.bankIfsc && `IFSC: ${s.bankIfsc}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function invoiceContactSnapshot(s: CompanyFinanceSettings, u: User) {
  const company = companyParty(s);
  const customer = customerParty(u);
  return {
    companyTradeName: company.tradeName || null,
    companyAddress: company.address || null,
    companyPhone: company.phone || null,
    companyEmail: company.email || null,
    customerAddress: customer.address || null,
    customerPhone: customer.phone || null,
    customerEmail: customer.email || null,
    footerNotes: s.invoiceFooterNotes || null,
    bankDetails: bankDetailsText(s) || null,
  };
}

export function resolveBillPlaceOfSupply(input: {
  companyState: string;
  companyStateCode: string | null;
  customer: Pick<User, "billingState" | "billingGstState" | "gstRegistrationState">;
  customerGstin?: string | null;
  selectedCode?: string | null;
}) {
  const selected = stateFromCode(input.selectedCode);
  const hasState = Boolean(
    input.customer.billingState?.trim() ||
      input.customer.billingGstState?.trim() ||
      input.customer.gstRegistrationState?.trim()
  );
  const fromGstin = !hasState && input.customerGstin ? stateFromCode(input.customerGstin.slice(0, 2)) : null;
  const override = selected ?? fromGstin;
  return resolvePlaceOfSupply({
    companyState: input.companyState,
    companyStateCode: input.companyStateCode,
    customerBillingState: override?.name ?? input.customer.billingState,
    customerBillingGstState: input.customer.billingGstState,
    customerGstRegistrationState: input.customer.gstRegistrationState,
  });
}
