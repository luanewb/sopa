/**
 * Generate a valid internal EAN-13 barcode (prefix 200 for in-store items).
 */
export function generateInternalEan13(): string {
  // Use 200 + 9 random digits = 12 digits, then compute EAN-13 check digit
  const randBytes = new Uint32Array(9);
  crypto.getRandomValues(randBytes);
  let base = '200';
  for (let i = 0; i < 9; i++) {
    base += String(randBytes[i] % 10);
  }
  const check = computeEan13CheckDigit(base);
  return base + String(check);
}

export function computeEan13CheckDigit(digits12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits12[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return computeEan13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

export function formatStockWithUnits(
  totalStock: number,
  baseUnit: string,
  units: { unit_name: string; conversion_rate: number; is_base: number }[]
): string {
  const formattedBase = Number.isInteger(totalStock)
    ? String(totalStock)
    : totalStock.toFixed(2).replace(/\.?0+$/, '');

  const largest = [...units]
    .filter((u) => u.is_base === 0 && u.conversion_rate > 1)
    .sort((a, b) => b.conversion_rate - a.conversion_rate)[0];

  if (!largest || totalStock < largest.conversion_rate) {
    return `${formattedBase} ${baseUnit}`;
  }

  const whole = Math.floor(totalStock / largest.conversion_rate);
  const rem = Number((totalStock - whole * largest.conversion_rate).toFixed(2));
  if (rem === 0) {
    return `${formattedBase} ${baseUnit} (${whole} ${largest.unit_name})`;
  }
  return `${formattedBase} ${baseUnit} (${whole} ${largest.unit_name} + ${rem} ${baseUnit})`;
}
