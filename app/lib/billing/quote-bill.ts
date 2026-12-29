import { prisma, withDbRetry } from "@/app/lib/prisma";
import { getCompanyFinanceSettings, toGstProfileRef } from "@/app/lib/finance/company-settings";
import { resolveTierFromUser } from "@/app/lib/finance/pricing-tier";
import { buildBill } from "./bill-build";
import { loadBillCustomer } from "./bill-context";
import type { parseBillQuoteInput } from "./bill-input";
import { loadSavedBill } from "./saved-bill";

export async function quoteBill(input: ReturnType<typeof parseBillQuoteInput>) {
  return withDbRetry(async () => {
    const [settings, saved, loadedCustomer, profileRows] = await Promise.all([
      getCompanyFinanceSettings(),
      input.invoiceId ? loadSavedBill(prisma, input.invoiceId) : Promise.resolve(null),
      input.invoiceId ? Promise.resolve(null) : loadBillCustomer(input.customerId),
      prisma.gstProfile.findMany(),
    ]);
    const customer = saved ? saved.invoice.user : loadedCustomer!;
    const tier = saved ? saved.tier : await resolveTierFromUser(loadedCustomer);
    const bill = await buildBill({
      db: prisma,
      settings: saved
        ? {
            ...settings,
            state: saved.invoice.companyState ?? settings.state,
            stateCode: saved.invoice.companyStateCode ?? settings.stateCode,
          }
        : settings,
      customer,
      tier,
      lines: input.lines,
      placeOfSupplyCode: input.placeOfSupplyCode ?? saved?.invoice.placeOfSupplyCode,
      customerGstin: input.customerGstin,
      saved: saved?.snapshots,
      profiles: profileRows.map((p) => ({ ...toGstProfileRef(p), isDefault: p.isDefault })),
    });
    return bill.quote;
  });
}
