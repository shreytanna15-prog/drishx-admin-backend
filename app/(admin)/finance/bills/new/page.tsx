"use client";

import { AdminPage } from "@/components/admin-shell";
import { BillEditor } from "@/components/billing/bill-editor";

export default function NewBillPage() {
  return (
    <AdminPage title="Create bill" subtitle="Bill lenses and extra items on one GST invoice">
      <BillEditor />
    </AdminPage>
  );
}
