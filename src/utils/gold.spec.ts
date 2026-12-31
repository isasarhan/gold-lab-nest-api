import { Karat } from 'src/modules/order/schema/order.schema';
import { invoiceGold, receiptGold } from './gold';

describe('gold', () => {
  it.each([
    [31.1, 999.9, 31.2532],
    [100, 995, 100],
    [100, 740, 74],
    [100, 865, 86.5],
    [100, 750, 75],
  ])('receipt: %d g of %d is %d g', (weight, karat, expected) => {
    expect(receiptGold(weight, karat)).toBeCloseTo(expected, 4);
  });

  it.each([
    [Karat.K18, 75.3769],
    [Karat.K21, 87.9397],
    [Karat.K24, 100],
  ])('invoice: 100 g of %s is %d g', (karat, expected) => {
    expect(invoiceGold(100, karat)).toBeCloseTo(expected, 4);
  });
});
