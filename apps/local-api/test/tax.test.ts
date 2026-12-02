import { describe, expect, it } from 'vitest';
import { computeInvoice, distributeDiscount } from '../src/services/tax';

describe('tax', () => {
  it('exclusive GST with CGST/SGST split and round-off', () => {
    const t = computeInvoice([{ qty: 2, unitPrice: 20000, taxRate: 500 }, { qty: 1, unitPrice: 4000, taxRate: 500 }], 0, false, true);
    expect(t.subtotal).toBe(44000);
    expect(t.taxTotal).toBe(2200);
    expect(t.cgst + t.sgst).toBe(2200);
    expect(t.grandTotal).toBe(46200);
    expect(t.roundOff).toBe(0);
  });
  it('inclusive GST keeps the menu price as the total', () => {
    const t = computeInvoice([{ qty: 1, unitPrice: 10500, taxRate: 500 }], 0, true, false);
    expect(t.taxable).toBe(10000);
    expect(t.taxTotal).toBe(500);
    expect(t.grandTotal).toBe(10500);
  });
  it('discount distributes exactly', () => {
    const d = distributeDiscount([333, 333, 334], 100);
    expect(d.reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('rounds to the nearest rupee', () => {
    const t = computeInvoice([{ qty: 1, unitPrice: 9990, taxRate: 500 }], 0, false, true);
    expect(t.grandTotal % 100).toBe(0);
    expect(t.grandTotal - t.roundOff).toBe(t.taxable + t.taxTotal);
  });
  it('rejects discount larger than subtotal', () => {
    expect(() => computeInvoice([{ qty: 1, unitPrice: 100, taxRate: 0 }], 200, false, false)).toThrow();
  });
});
