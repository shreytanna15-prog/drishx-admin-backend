import { prisma, withDbRetry } from "@/app/lib/prisma";
import { getCompanyFinanceSettings, toGstProfileRef } from "@/app/lib/finance/company-settings";
import { previewInvoiceNumber } from "@/app/lib/finance/invoice-number";
import { resolveTierFromUser } from "@/app/lib/finance/pricing-tier";
import { assessStaffOnBehalfOrderEligibility } from "@/app/lib/customer-order-eligibility";
import { BillingError } from "./billing-error";
import { addBillDays, parseBillDate, toBillDateString } from "./bill-dates";
import { bankDetailsText, companyParty, customerParty, resolveBillPlaceOfSupply } from "./bill-parties";
import type { BillContext } from "./bill-types";

export async function loadBillCustomer(customerId: string, db: Pick<typeof prisma, "user"> = prisma) {
  const customer = await db.user.findUnique({
    where: { id: customerId },
    include: { pricingTier: true },
  });
  if (!customer || customer.role !== "CUSTOMER") {
    throw new BillingError("Customer not found.", 404, "CUSTOMER_NOT_FOUND");
  }
  return customer;
}

export async function getBillContext(customerId: string | null, date?: string | null): Promise<BillContext> {
  return withDbRetry(async () => {
    const billDate = date && parseBillDate(date) ? date : toBillDateString(new Date());
    const [settings, nextInvoiceNumber, profiles, services, customer] = await Promise.all([
      getCompanyFinanceSettings(),
      previewInvoiceNumber(parseBillDate(billDate)!),
      prisma.gstProfile.findMany({ orderBy: [{ isDefault: "desc" }, { name: "asc" }] }),
      prisma.deliveryService.findMany({
        where: { isActive: true },
        orderBy: { serviceName: "asc" },
        select: { id: true, serviceName: true },
      }),
      customerId ? loadBillCustomer(customerId) : null,
    ]);
    const paymentTermsDays = settings.paymentTermsDays ?? 30;
    let customerContext: BillContext["customer"] = null;
    if (customer) {
      const eligibility = assessStaffOnBehalfOrderEligibility(customer);
      const pos = resolveBillPlaceOfSupply({
        companyState: settings.state,
        companyStateCode: settings.stateCode,
        customer,
        customerGstin: customer.gstNumber,
      });
      customerContext = {
        id: customer.id,
        party: customerParty(customer),
        state: customer.billingState || customer.state,
        tier: await resolveTierFromUser(customer),
        placeOfSupplyCode: pos.placeOfSupplyCode,
        eligibilityError: eligibility.ok ? null : eligibility.message,
      };
    }
    return {
      company: { ...companyParty(settings), state: settings.state, stateCode: settings.stateCode },
      footerNotes: settings.invoiceFooterNotes ?? "",
      bankDetails: bankDetailsText(settings),
      paymentTermsDays,
      billDate,
      dueDate: addBillDays(billDate, paymentTermsDays),
      nextInvoiceNumber,
      gstProfiles: profiles.map((p) => ({ ...toGstProfileRef(p), isDefault: p.isDefault })),
      deliveryServices: services.map((s) => ({ id: s.id, label: s.serviceName })),
      customer: customerContext,
    };
  });
}
