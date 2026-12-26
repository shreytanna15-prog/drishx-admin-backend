import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";

export default function LensProductVariantLoading() {
  return (
    <AdminPage title="Variant" subtitle="Loading catalog">
      <DetailSkeleton />
    </AdminPage>
  );
}
