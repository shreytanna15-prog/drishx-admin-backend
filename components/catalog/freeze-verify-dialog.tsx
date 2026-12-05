"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  Check,
  FileSpreadsheet,
  PencilLine,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CatalogStockCheckSession } from "@/app/lib/admin-stock";

type Props = {
  session: CatalogStockCheckSession;
  busy: boolean;
  onCancel: () => void;
  onVerifySame: () => void;
  onChangeManually: () => void;
  onImportExcel: () => void;
  onClose: () => void;
};

function ActionRow({
  title,
  description,
  icon,
  disabled,
  onClick,
  tone = "default",
}: {
  title: string;
  description: string;
  icon: ReactNode;
  disabled?: boolean;
  onClick: () => void;
  tone?: "default" | "primary" | "danger";
}) {
  const toneClass =
    tone === "primary"
      ? "border-(--brand-primary)/40 bg-(--brand-primary)/10 hover:bg-(--brand-primary)/15"
      : tone === "danger"
        ? "border-red-500/25 bg-red-500/5 hover:bg-red-500/10"
        : "border-(--brand-card-border) bg-transparent hover:bg-(--brand-text)/5";

  const titleClass =
    tone === "primary"
      ? "text-(--brand-text)"
      : tone === "danger"
        ? "text-red-400"
        : "text-(--brand-text)";

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors disabled:pointer-events-none disabled:opacity-50 ${toneClass}`}
    >
      <span
        className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md ${
          tone === "primary"
            ? "bg-(--brand-primary) text-[#0B0F14]"
            : tone === "danger"
              ? "bg-red-500/15 text-red-400"
              : "bg-(--brand-text)/8 text-(--brand-text-muted)"
        }`}
        aria-hidden
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${titleClass}`}>
          {title}
        </span>
        <span className="mt-0.5 block text-xs leading-snug text-(--brand-text-muted)">
          {description}
        </span>
      </span>
    </button>
  );
}

export function FreezeVerifyDialog({
  session,
  busy,
  onCancel,
  onVerifySame,
  onChangeManually,
  onImportExcel,
  onClose,
}: Props) {
  const productId = session.productId ?? "";
  const variantId = session.seedVariantId ?? "";
  const canOpenSheet = Boolean(productId && variantId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="freeze-verify-title"
        className="w-full max-w-md rounded-xl border border-(--brand-card-border) bg-(--brand-card) shadow-xl"
      >
        <div className="border-b border-(--brand-card-border) px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="freeze-verify-title"
                className="text-base font-bold tracking-tight text-(--brand-text)"
              >
                Verify freeze
              </h2>
              <p className="mt-1 text-sm font-medium text-(--brand-text)">
                {session.productName || "Unknown product"}
              </p>
              <p className="mt-0.5 text-xs text-(--brand-text-muted)">
                {session.rangeLabel
                  ? `${session.rangeLabel}${
                      session.axis != null ? ` · Axis ${session.axis}` : ""
                    }`
                  : session.seedVariantId
                    ? "Sheet freeze"
                    : "Legacy product-wide"}
                {session.lineCount > 0
                  ? ` · ${session.lineCount} leaves`
                  : ""}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0 text-(--brand-text-muted)"
              disabled={busy}
              onClick={onClose}
              aria-label="Close"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <div className="space-y-5 px-5 py-4">
          <section>
            <h3 className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-(--brand-text-muted)">
              Update quantities
            </h3>
            <div className="flex flex-col gap-2">
              <ActionRow
                title="Change manually"
                description="Stay frozen (RESOLVING) and edit on-hand in Stock Adjustment."
                icon={<PencilLine className="size-4" />}
                disabled={busy || !canOpenSheet}
                onClick={onChangeManually}
              />
              <ActionRow
                title="Import Excel"
                description="Stay frozen and apply Counted diffs from the check workbook."
                icon={<FileSpreadsheet className="size-4" />}
                disabled={busy || !canOpenSheet}
                onClick={onImportExcel}
              />
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-(--brand-text-muted)">
              Finish without changes
            </h3>
            <div className="flex flex-col gap-2">
              <ActionRow
                title="Verify same"
                description="Counts match system. Lift freeze with no stock adjustment."
                icon={<Check className="size-4" strokeWidth={2.5} />}
                tone="primary"
                disabled={busy}
                onClick={onVerifySame}
              />
              <ActionRow
                title="Cancel freeze"
                description="Discard this check. Lift freeze with no stock change."
                icon={<X className="size-4" />}
                tone="danger"
                disabled={busy}
                onClick={onCancel}
              />
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-(--brand-card-border) px-5 py-3">
          {canOpenSheet ? (
            <Link
              href={`/inventory/stock-checks/${productId}/${variantId}`}
              className="text-xs font-medium text-(--brand-text-muted) underline-offset-2 hover:text-(--brand-text) hover:underline"
            >
              Open check matrix
            </Link>
          ) : (
            <span />
          )}
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            disabled={busy}
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
