"use client";

import { useParams } from "next/navigation";
import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";
import { BillEditor } from "@/components/billing/bill-editor";
import { BillingError } from "@/components/billing/billing-ui";
import { useGetBill } from "@/app/lib/modules/billing/query/use-billing";

export default function EditBillPage() {
  const id = String(useParams().id);
  const bill = useGetBill(id);
  return (
    <AdminPage title={bill.data ? `Edit ${bill.data.invoiceNumber}` : "Edit bill"} subtitle="Changes apply to this bill only">
      {bill.data ? (
        <BillEditor key={bill.data.updatedAt} saved={bill.data} />
      ) : bill.error ? (
        <BillingError error={bill.error} onRetry={() => void bill.refetch()} />
      ) : (
        <DetailSkeleton cards={3} />
      )}
    </AdminPage>
  );
}
