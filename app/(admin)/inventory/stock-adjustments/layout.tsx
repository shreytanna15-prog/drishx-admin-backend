import { FreezeCartBubble } from "@/components/catalog/freeze-cart-bubble";

export default function StockAdjustmentsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}
      <FreezeCartBubble />
    </>
  );
}