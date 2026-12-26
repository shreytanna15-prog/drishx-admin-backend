import { AdminPage } from "@/components/admin-shell";
import { DetailSkeleton } from "@/components/admin-skeletons";

export default function LensProductParentLoading() {
  return (
    <AdminPage title="Product parent" subtitle="Loading catalog">
      <DetailSkeleton />
    </AdminPage>
  );
}
