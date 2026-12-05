import { FreezeCartBubble } from "@/components/catalog/freeze-cart-bubble";

export default function StockChecksLayout({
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
