import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { prisma } from "@/app/lib/prisma";
import { getCompanyFinanceSettings } from "@/app/lib/finance/company-settings";
import { invoiceListColumnVisible } from "@/app/lib/finance/invoice-customer-redaction";
import { formatBillDate } from "@/app/lib/billing/bill-dates";
import { buildInvoiceDocument } from "@/app/lib/billing/invoice-document";

let cachedLogoDataUrl: string | null | undefined;

function getLogoDataUrl(): string | null {
  if (cachedLogoDataUrl !== undefined) return cachedLogoDataUrl;
  try {
    const buf = readFileSync(join(process.cwd(), "public", "logo-mark.png"));
    cachedLogoDataUrl = `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    cachedLogoDataUrl = null;
  }
  return cachedLogoDataUrl;
}

const money = (n: unknown) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rateMoney = (n: unknown) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

/** Simple HTML tax invoice — browsers can print / save as PDF. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) {
    return auth.error;
  }
  const session = auth.session;
  const { id } = await params;
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: {
      lines: { orderBy: { lineNumber: "asc" } },
      user: true,
      order: { select: { orderNumber: true, id: true, isBill: true } },
    },
  });

  if (!invoice) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if (session.role === "CUSTOMER" && invoice.userId !== session.userId) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const doc = buildInvoiceDocument(invoice, await getCompanyFinanceSettings());
  const isStaff = invoiceListColumnVisible(session.role);
  const { company, customer, totals } = doc;
  // Inline public/logo-mark.png so blob: print previews and offline saved HTML render the logo reliably.
  const logo = getLogoDataUrl() ?? new URL("/logo-mark.png", req.nextUrl.origin).toString();

  const linesHtml = doc.lines
    .map(
      (l) => `
      <tr>
        <td>${l.lineNumber}</td>
        <td><strong>${escapeHtml(l.itemName)}</strong>${l.description ? `<br/><small>${escapeHtml(l.description)}</small>` : ""}</td>
        <td>${escapeHtml(l.hsnCode)}</td>
        <td>${l.gstRatePercent}%</td>
        <td>${l.quantity} ${escapeHtml(l.unitLabel)}</td>
        ${isStaff ? `<td class="num">${l.listUnitPrice == null ? "—" : rateMoney(l.listUnitPrice)}</td>` : ""}
        <td class="num">${rateMoney(l.unitPrice)}</td>
        <td class="num">${money(l.discountAmount)}${l.discountPercent ? `<br/><small>${l.discountPercent}%</small>` : ""}</td>
        <td class="num">${money(l.taxableAmount)}</td>
        <td class="num">${money(l.lineTotal)}</td>
      </tr>`
    )
    .join("");

  const totalRow = (label: string, value: number, strong = false) =>
    `<tr${strong ? ' class="grand"' : ""}><td>${label}</td><td class="num">${money(value)}</td></tr>`;
  const party = (p: typeof customer) =>
    [
      p.address ? `<div class="pre">${escapeHtml(p.address)}</div>` : "",
      p.phone ? `<div>Phone: ${escapeHtml(p.phone)}</div>` : "",
      p.email ? `<div>Email: ${escapeHtml(p.email)}</div>` : "",
      `<div>GSTIN: ${escapeHtml(p.gstin || "—")}</div>`,
    ].join("");

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(doc.invoiceNumber)}</title>
<style>
  body{font-family:Segoe UI,Arial,sans-serif;color:#111;margin:24px auto;max-width:1000px;padding:0 16px;font-size:13px;}
  h1{font-size:20px;margin:0 0 4px;}
  h2{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#555;margin:0 0 6px;}
  .muted{color:#555;font-size:12px;}
  .pre{white-space:pre-line;}
  .head{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;border-bottom:2px solid #111;padding-bottom:16px;}
  .brand{display:flex;gap:12px;align-items:flex-start;}
  .brand img{width:48px;height:48px;object-fit:contain;}
  .meta{text-align:right;}
  .meta td{padding:2px 0 2px 12px;}
  .parties{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;margin-top:16px;}
  .wrap{overflow-x:auto;}
  table.items{width:100%;border-collapse:collapse;margin-top:16px;font-size:12px;}
  .items th,.items td{border:1px solid #ccc;padding:6px;text-align:left;vertical-align:top;}
  .items th{background:#f3f3f3;}
  .num,.items .num{text-align:right;white-space:nowrap;}
  .foot{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;margin-top:16px;}
  .totals{width:300px;margin-left:auto;border-collapse:collapse;}
  .totals td{padding:3px 6px;}
  .grand td{border-top:2px solid #111;font-weight:700;font-size:15px;padding-top:6px;}
  @media print{.no-print{display:none}body{margin:0;max-width:none}}
</style></head><body>
<button class="no-print" onclick="window.print()">Print / Save PDF</button>
<div class="head">
  <div class="brand">
    <img src="${escapeHtml(logo)}" alt="DrishX"/>
    <div>
      <h1>${escapeHtml(company.name)}</h1>
      ${company.tradeName && company.tradeName !== company.name ? `<div>${escapeHtml(company.tradeName)}</div>` : ""}
      <div class="muted">${party(company)}<div>State: ${escapeHtml(company.state)} (${escapeHtml(company.stateCode)})</div></div>
    </div>
  </div>
  <div class="meta">
    <h1>Tax Invoice</h1>
    <table>
      <tr><td class="muted">Invoice no.</td><td><strong>${escapeHtml(doc.invoiceNumber)}</strong></td></tr>
      <tr><td class="muted">Date</td><td>${formatBillDate(doc.billDate)}</td></tr>
      <tr><td class="muted">Due date</td><td>${formatBillDate(doc.dueDate)}</td></tr>
      <tr><td class="muted">Order</td><td>${doc.orderNumber ?? escapeHtml(doc.orderId.slice(-8))}</td></tr>
      <tr><td class="muted">Status</td><td>${escapeHtml(doc.status)}</td></tr>
    </table>
  </div>
</div>
<div class="parties">
  <div>
    <h2>Bill To</h2>
    <strong>${escapeHtml(customer.name)}</strong>
    <div class="muted">${party(customer)}</div>
  </div>
  <div>
    <h2>Place of supply</h2>
    <div>${escapeHtml(doc.placeOfSupplyState || "—")}${doc.placeOfSupplyCode ? ` (${escapeHtml(doc.placeOfSupplyCode)})` : ""}</div>
    <div class="muted">${doc.isInterState ? "Inter-state (IGST)" : "Intra-state (CGST + SGST)"}</div>
  </div>
</div>
<div class="wrap"><table class="items">
  <thead>
    <tr>
      <th>#</th><th>Item</th><th>HSN</th><th>GST</th><th>Qty</th>${isStaff ? '<th class="num">List /pc</th>' : ""}<th class="num">Unit price</th><th class="num">Discount</th>
      <th class="num">Taxable</th><th class="num">Total</th>
    </tr>
  </thead>
  <tbody>${linesHtml || `<tr><td colspan="${isStaff ? 10 : 9}">No lines — legacy invoice ${money(totals.grandTotal)}</td></tr>`}</tbody>
</table></div>
<div class="foot">
  <div style="flex:1;min-width:220px">
    ${doc.bankDetails ? `<h2>Bank details</h2><div class="muted pre">${escapeHtml(doc.bankDetails)}</div>` : ""}
    ${doc.footerNotes ? `<h2 style="margin-top:12px">Notes</h2><div class="muted pre">${escapeHtml(doc.footerNotes)}</div>` : ""}
  </div>
  <table class="totals">
    ${totalRow("Subtotal", totals.grossAmount)}
    ${totalRow("Discount", totals.discountAmount)}
    ${totalRow("Taxable amount", totals.taxableAmount)}
    ${doc.isInterState ? totalRow("IGST", totals.igstAmount) : totalRow("CGST", totals.cgstAmount) + totalRow("SGST", totals.sgstAmount)}
    ${totals.roundingAdjustment ? totalRow("Rounding", totals.roundingAdjustment) : ""}
    ${totalRow("Grand total", totals.grandTotal, true)}
    ${totalRow("Paid", doc.amountPaid)}
    ${totalRow("Outstanding", doc.amountOutstanding)}
  </table>
</div>
</body></html>`;

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `inline; filename="${invoice.invoiceNumber.replace(/[^\w.-]+/g, "-")}.html"`,
    },
  });
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
