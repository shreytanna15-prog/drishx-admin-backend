import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";

export default function LensProductVariantEditLoading() {
  return (
    <AdminPage title="Edit variant" subtitle="Loading catalog">
      <DetailSkeleton />
    </AdminPage>
  );
}
