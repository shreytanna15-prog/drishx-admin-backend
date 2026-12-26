import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";

export default function LensProductParentEditLoading() {
  return (
    <AdminPage title="Edit product" subtitle="Loading catalog">
      <DetailSkeleton />
    </AdminPage>
  );
}
