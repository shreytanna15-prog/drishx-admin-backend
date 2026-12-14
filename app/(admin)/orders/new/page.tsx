"use client";

import { AdminPage } from "@/components/admin-shell";
import { AdminCreateOrderPanel } from "@/components/admin-create-order-panel";

export default function AdminCreateOrderPage() {
  return (
    <AdminPage
      title="Create Order"
      subtitle="Catalog shop with customer tabs (session cart per browser tab) or RX prescription"
    >
      <AdminCreateOrderPanel />
    </AdminPage>
  );
}
