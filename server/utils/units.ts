import { AppError } from './errors.js';

export type BaseUnit = 'g' | 'ml' | 'pcs';

const ALLOWED_UNITS: Record<BaseUnit, Record<string, number>> = {
  g: { g: 1, kg: 1000 },
  ml: { ml: 1, l: 1000 },
  pcs: { pcs: 1 },
};

const ALLOWED_LABELS: Record<BaseUnit, string> = {
  g: 'g atau kg',
  ml: 'ml atau L',
  pcs: 'pcs',
};

/**
 * Converts a user-entered quantity and unit once into the ingredient's integer base unit.
 * Rejects incompatible units, non-positive values, and fractional base quantities (including pcs).
 */
export function convertToBaseUnit(
  rawQuantity: unknown,
  rawUnit: unknown,
  baseUnit: BaseUnit,
): number {
  const quantity = typeof rawQuantity === 'string' ? Number(rawQuantity.trim()) : Number(rawQuantity);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new AppError(400, 'Jumlah harus berupa angka lebih besar dari 0.', 'INVALID_QUANTITY', {
      quantity: 'Masukkan jumlah yang lebih besar dari 0.',
    });
  }

  const normalizedUnit = typeof rawUnit === 'string' ? rawUnit.trim().toLowerCase() : '';
  const factor = ALLOWED_UNITS[baseUnit][normalizedUnit];
  if (!factor) {
    throw new AppError(
      400,
      `Satuan "${String(rawUnit ?? '')}" tidak cocok untuk bahan bersatuan ${baseUnit}. Gunakan ${ALLOWED_LABELS[baseUnit]}.`,
      'INCOMPATIBLE_UNIT',
      {
        unit: `Gunakan satuan ${ALLOWED_LABELS[baseUnit]} untuk bahan ini.`,
      },
    );
  }

  if (baseUnit === 'pcs' && !Number.isInteger(quantity)) {
    throw new AppError(
      400,
      'Jumlah untuk satuan pcs harus berupa bilangan bulat (tidak boleh pecahan).',
      'FRACTIONAL_PCS',
      {
        quantity: 'Jumlah pcs harus bilangan bulat, misalnya 1, 5, atau 10.',
      },
    );
  }

  const converted = quantity * factor;
  const rounded = Math.round(converted);
  if (Math.abs(converted - rounded) > 1e-6 || rounded <= 0) {
    throw new AppError(
      400,
      `Hasil konversi ke satuan dasar (${baseUnit}) harus berupa bilangan bulat positif.`,
      'NON_INTEGER_BASE_QUANTITY',
      {
        quantity: `Jumlah harus menghasilkan bilangan bulat dalam satuan ${baseUnit}.`,
      },
    );
  }

  return rounded;
}
