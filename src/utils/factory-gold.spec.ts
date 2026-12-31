import { averageFineness, karatGroupOf, pureMg, toFineness, toGrams, toKarat, toMg } from './factory-gold';

describe('factory gold', () => {
  const pure = (grams: number, karat: number) => toGrams(pureMg(toMg(grams), toFineness(karat)));

  it('stores grams and karats as whole numbers', () => {
    expect(toMg(0.1) + toMg(0.2)).toBe(300);
    expect(toMg(1.005)).toBe(1005);
    expect(toFineness(746.25)).toBe(746250);
    expect(toKarat(746250)).toBe(746.25);
  });

  it('counts pure gold in 995 for every karat', () => {
    expect(pure(100, 995)).toBe(100);
    expect(pure(1000, 746)).toBe(749.749);
    expect(pure(980, 752.5)).toBe(741.156);
    expect(pure(31.1, 999.9)).toBe(31.253);
  });

  it('gives the Gourmet example: 8.593g waiting and 0.553g lost', () => {
    const waiting = toMg(pure(1000, 746)) - toMg(pure(980, 752.5));
    expect(waiting).toBe(8593);
    expect(waiting - toMg(pure(8.04, 995))).toBe(553);
  });

  it('finds the average karat', () => {
    const weight = toMg(200);
    const gold = pureMg(toMg(100), toFineness(740)) + pureMg(toMg(100), toFineness(750));
    expect(toKarat(averageFineness(weight, gold))).toBeCloseTo(745, 1);
    expect(averageFineness(0, 0)).toBe(0);
  });

  it('groups karats, and leaves unusual ones to the accountant', () => {
    expect([740, 746, 752.5].map((karat) => karatGroupOf(karat))).toEqual(['18K', '18K', '18K']);
    expect([860, 865, 875].map((karat) => karatGroupOf(karat))).toEqual(['21K', '21K', '21K']);
    expect([995, 999.9].map((karat) => karatGroupOf(karat))).toEqual(['24K', '24K']);
    expect(karatGroupOf(910)).toBeUndefined();
  });
});
