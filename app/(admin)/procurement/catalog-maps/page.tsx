"use client";

import { useSearchParams } from "next/navigation";
import { AdminPage } from "@/components/admin-shell";
import { CatalogMapsWorkspace } from "@/components/catalog-maps-workspace";

export default function CatalogMapsPage() {
  const searchParams = useSearchParams();
  const supplierId = searchParams.get("supplierId");

  return (
    <AdminPage
      title="Catalog maps"
      subtitle="Map supplier Excel titles and phrases to your DrishX catalog. One mapping can apply to many suppliers. Catalog SKUs stay source of truth."
    >
      <CatalogMapsWorkspace initialSupplierId={supplierId} />
    </AdminPage>
  );
}
