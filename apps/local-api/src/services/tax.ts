/**
 * GST invoice arithmetic. All values integer paise; tax rate in basis points.
 * Intra-state supply: tax split equally into CGST and SGST.
 */
export interface LineInput {
  qty: number;
  unitPrice: number;
  taxRate: number;
}
export interface LineResult extends LineInput {
  gross: number;
  discount: number;
  taxable: number;
  taxAmount: number;
  lineTotal: number;
}
export interface InvoiceTotals {
  lines: LineResult[];
  subtotal: number;
  discount: number;
  taxable: number;
  cgst: number;
  sgst: number;
  taxTotal: number;
  roundOff: number;
  grandTotal: number;
}

/** Spread a bill-level discount across lines in proportion to their value; remainder goes to the largest line. */
export function distributeDiscount(grosses: number[], discount: number): number[] {
  const total = grosses.reduce((a, b) => a + b, 0);
  if (discount <= 0 || total <= 0) return grosses.map(() => 0);
  const shares = grosses.map((g) => Math.floor((g * discount) / total));
  let rest = discount - shares.reduce((a, b) => a + b, 0);
  const order = grosses.map((g, i) => [g, i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) shares[order[k][1]]++;
  return shares;
}

export function computeInvoice(lines: LineInput[], discount: number, pricesIncludeTax: boolean, roundOff: boolean): InvoiceTotals {
  if (!lines.length) throw new Error('Invoice needs at least one line');
  const grosses = lines.map((l) => l.qty * l.unitPrice);
  const subtotal = grosses.reduce((a, b) => a + b, 0);
  if (discount < 0 || discount > subtotal) throw new Error('Discount must be between 0 and the bill subtotal');
  const discounts = distributeDiscount(grosses, discount);

  const results: LineResult[] = lines.map((l, i) => {
    const net = grosses[i] - discounts[i];
    let taxable: number;
    let taxAmount: number;
    if (pricesIncludeTax) {
      taxable = Math.round((net * 10000) / (10000 + l.taxRate));
      taxAmount = net - taxable;
    } else {
      taxable = net;
      taxAmount = Math.round((taxable * l.taxRate) / 10000);
    }
    return { ...l, gross: grosses[i], discount: discounts[i], taxable, taxAmount, lineTotal: taxable + taxAmount };
  });

  const taxable = results.reduce((a, r) => a + r.taxable, 0);
  const taxTotal = results.reduce((a, r) => a + r.taxAmount, 0);
  const cgst = Math.floor(taxTotal / 2);
  const sgst = taxTotal - cgst;
  const exact = taxable + taxTotal;
  const grandTotal = roundOff ? Math.round(exact / 100) * 100 : exact;
  return { lines: results, subtotal, discount, taxable, cgst, sgst, taxTotal, roundOff: grandTotal - exact, grandTotal };
}
