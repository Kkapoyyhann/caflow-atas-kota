const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('id-ID');

export function formatIdr(amount: number): string {
  return idrFormatter.format(amount).replace(/\s/g, '');
}

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

export function formatQuantity(value: number, unit: string): string {
  return `${formatNumber(value)} ${unit}`;
}

export function formatSignedQuantity(delta: number, unit: string): string {
  const prefix = delta > 0 ? '+' : '';
  return `${prefix}${formatNumber(delta)} ${unit}`;
}

export function getTodayWibDateInput(): string {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentWibMonthInput(): string {
  return getTodayWibDateInput().slice(0, 7);
}
