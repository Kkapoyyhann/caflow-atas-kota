import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, runImmediateTransaction } from './connection.js';
import { runMigrations } from './migrate.js';

export interface DemoIngredientSeed {
  code: string;
  name: string;
  baseUnit: 'g' | 'ml' | 'pcs';
  lowStockThreshold: number;
  warehouseQuantity: number;
  operationsQuantity: number;
}

export interface DemoMenuSeed {
  code: string;
  name: string;
  category: string;
  priceIdr: number;
  recipe: Array<{ ingredientCode: string; quantityBase: number }>;
}

export const DEMO_INGREDIENTS: DemoIngredientSeed[] = [
  {
    code: 'ING-BEANS-01',
    name: 'Biji Kopi House Blend',
    baseUnit: 'g',
    lowStockThreshold: 200,
    warehouseQuantity: 2000,
    operationsQuantity: 0,
  },
  {
    code: 'ING-SINGLE-01',
    name: 'Biji Kopi Single Origin (V60)',
    baseUnit: 'g',
    lowStockThreshold: 150,
    warehouseQuantity: 1500,
    operationsQuantity: 300,
  },
  {
    code: 'ING-MILK-01',
    name: 'Susu UHT Full Cream',
    baseUnit: 'ml',
    lowStockThreshold: 500,
    warehouseQuantity: 5000,
    operationsQuantity: 1000,
  },
  {
    code: 'ING-AREN-01',
    name: 'Sirup Gula Aren',
    baseUnit: 'ml',
    lowStockThreshold: 250,
    warehouseQuantity: 2000,
    operationsQuantity: 500,
  },
  {
    code: 'ING-SYRUP-01',
    name: 'Sirup Vanilla & Hazelnut',
    baseUnit: 'ml',
    lowStockThreshold: 200,
    warehouseQuantity: 1500,
    operationsQuantity: 400,
  },
  {
    code: 'ING-MATCHA-01',
    name: 'Bubuk Matcha Ceremonial',
    baseUnit: 'g',
    lowStockThreshold: 100,
    warehouseQuantity: 1000,
    operationsQuantity: 150,
  },
  {
    code: 'ING-TEA-01',
    name: 'Daun Teh & Citrus Blend',
    baseUnit: 'g',
    lowStockThreshold: 80,
    warehouseQuantity: 800,
    operationsQuantity: 200,
  },
  {
    code: 'ING-CUP-01',
    name: 'Gelas Cup 12oz',
    baseUnit: 'pcs',
    lowStockThreshold: 25,
    warehouseQuantity: 200,
    operationsQuantity: 50,
  },
  {
    code: 'ING-CROIS-01',
    name: 'Croissant Butter (Frozen)',
    baseUnit: 'pcs',
    lowStockThreshold: 5,
    warehouseQuantity: 30,
    operationsQuantity: 10,
  },
  {
    code: 'ING-CAKE-01',
    name: 'Burnt Cheesecake Slice',
    baseUnit: 'pcs',
    lowStockThreshold: 4,
    warehouseQuantity: 20,
    operationsQuantity: 8,
  },
];

export const DEMO_MENUS: DemoMenuSeed[] = [
  {
    code: 'MNU-AMERICANO-01',
    name: 'Americano Demo',
    category: 'Kopi',
    priceIdr: 15000,
    recipe: [{ ingredientCode: 'ING-BEANS-01', quantityBase: 18 }],
  },
  {
    code: 'MNU-LATTE-01',
    name: 'Cafe Latte',
    category: 'Kopi',
    priceIdr: 28000,
    recipe: [
      { ingredientCode: 'ING-BEANS-01', quantityBase: 18 },
      { ingredientCode: 'ING-MILK-01', quantityBase: 150 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-CAPPU-01',
    name: 'Cappuccino',
    category: 'Kopi',
    priceIdr: 28000,
    recipe: [
      { ingredientCode: 'ING-BEANS-01', quantityBase: 18 },
      { ingredientCode: 'ING-MILK-01', quantityBase: 120 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-V60-01',
    name: 'Manual Brew V60',
    category: 'Kopi',
    priceIdr: 26000,
    recipe: [
      { ingredientCode: 'ING-SINGLE-01', quantityBase: 15 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-KOPSUS-01',
    name: 'Es Kopi Susu Atas Kota',
    category: 'Signature',
    priceIdr: 22000,
    recipe: [
      { ingredientCode: 'ING-BEANS-01', quantityBase: 18 },
      { ingredientCode: 'ING-MILK-01', quantityBase: 120 },
      { ingredientCode: 'ING-AREN-01', quantityBase: 25 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-HAZEL-01',
    name: 'Hazelnut Iced Coffee',
    category: 'Signature',
    priceIdr: 26000,
    recipe: [
      { ingredientCode: 'ING-BEANS-01', quantityBase: 18 },
      { ingredientCode: 'ING-MILK-01', quantityBase: 120 },
      { ingredientCode: 'ING-SYRUP-01', quantityBase: 20 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-VANILLA-01',
    name: 'Vanilla Latte',
    category: 'Signature',
    priceIdr: 27000,
    recipe: [
      { ingredientCode: 'ING-BEANS-01', quantityBase: 18 },
      { ingredientCode: 'ING-MILK-01', quantityBase: 130 },
      { ingredientCode: 'ING-SYRUP-01', quantityBase: 20 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-MATCHA-01',
    name: 'Es Matcha Latte',
    category: 'Non-Kopi',
    priceIdr: 25000,
    recipe: [
      { ingredientCode: 'ING-MATCHA-01', quantityBase: 10 },
      { ingredientCode: 'ING-MILK-01', quantityBase: 150 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-LEMONTEA-01',
    name: 'Iced Citrus Lemon Tea',
    category: 'Mocktail',
    priceIdr: 22000,
    recipe: [
      { ingredientCode: 'ING-TEA-01', quantityBase: 8 },
      { ingredientCode: 'ING-SYRUP-01', quantityBase: 20 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-MOCKTAIL-01',
    name: 'Citrus Coffee Mocktail',
    category: 'Mocktail',
    priceIdr: 28000,
    recipe: [
      { ingredientCode: 'ING-SINGLE-01', quantityBase: 15 },
      { ingredientCode: 'ING-TEA-01', quantityBase: 8 },
      { ingredientCode: 'ING-SYRUP-01', quantityBase: 15 },
      { ingredientCode: 'ING-CUP-01', quantityBase: 1 },
    ],
  },
  {
    code: 'MNU-CROIS-01',
    name: 'Croissant Hangat',
    category: 'Makanan',
    priceIdr: 24000,
    recipe: [{ ingredientCode: 'ING-CROIS-01', quantityBase: 1 }],
  },
  {
    code: 'MNU-CHEESE-01',
    name: 'Burnt Cheesecake Slice',
    category: 'Makanan',
    priceIdr: 32000,
    recipe: [{ ingredientCode: 'ING-CAKE-01', quantityBase: 1 }],
  },
];

/**
 * Idempotent demo seed. Uses INSERT OR IGNORE so re-running never doubles
 * or overwrites existing balances.
 */
export function seedDemoData(db: DatabaseSync): {
  ingredientsSeeded: number;
  menusSeeded: number;
} {
  const now = new Date().toISOString();
  let ingredientsSeeded = 0;
  let menusSeeded = 0;

  runImmediateTransaction(db, () => {
    const insertIngredient = db.prepare(`
      INSERT OR IGNORE INTO ingredients (code, name, base_unit, low_stock_threshold, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    const findIngredient = db.prepare('SELECT id FROM ingredients WHERE code = ?');
    const insertBalance = db.prepare(`
      INSERT OR IGNORE INTO inventory_balances (ingredient_id, location, quantity, updated_at)
      VALUES (?, ?, ?, ?)
    `);

    const ingredientIds = new Map<string, number>();

    for (const item of DEMO_INGREDIENTS) {
      const res = insertIngredient.run(
        item.code,
        item.name,
        item.baseUnit,
        item.lowStockThreshold,
        now,
      );
      if (Number(res.changes) > 0) {
        ingredientsSeeded += 1;
      }
      const row = findIngredient.get(item.code) as { id: number };
      ingredientIds.set(item.code, row.id);

      insertBalance.run(row.id, 'warehouse', item.warehouseQuantity, now);
      insertBalance.run(row.id, 'operations', item.operationsQuantity, now);
    }

    const insertMenu = db.prepare(`
      INSERT OR IGNORE INTO menu_items (code, name, category, price_idr, is_active, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `);
    const findMenu = db.prepare('SELECT id FROM menu_items WHERE code = ?');
    const insertRecipe = db.prepare(`
      INSERT OR IGNORE INTO recipe_lines (menu_item_id, ingredient_id, quantity_base)
      VALUES (?, ?, ?)
    `);

    for (const menu of DEMO_MENUS) {
      const res = insertMenu.run(menu.code, menu.name, menu.category, menu.priceIdr, now);
      if (Number(res.changes) > 0) {
        menusSeeded += 1;
      }
      const menuRow = findMenu.get(menu.code) as { id: number };
      for (const line of menu.recipe) {
        const ingredientId = ingredientIds.get(line.ingredientCode);
        if (!ingredientId) {
          throw new Error(`Kode bahan resep tidak ditemukan: ${line.ingredientCode}`);
        }
        insertRecipe.run(menuRow.id, ingredientId, line.quantityBase);
      }
    }
  });

  return { ingredientsSeeded, menusSeeded };
}

/**
 * Resets all simulated demo records back to the pristine initial balances
 * (useful during repeated classroom demo rehearsals).
 */
export function resetDemoDatabase(db: DatabaseSync): {
  ingredientsSeeded: number;
  menusSeeded: number;
} {
  runImmediateTransaction(db, () => {
    db.exec(`
      DELETE FROM kitchen_tickets;
      DELETE FROM payments;
      DELETE FROM stock_reservations;
      DELETE FROM order_recipe_snapshots;
      DELETE FROM order_items;
      DELETE FROM orders;
      DELETE FROM shifts;
      DELETE FROM stock_movements;
      DELETE FROM inventory_balances;
      DELETE FROM recipe_lines;
      DELETE FROM menu_items;
      DELETE FROM ingredients;
      DELETE FROM sqlite_sequence;
    `);
  });

  return seedDemoData(db);
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const db = openDatabase();
  try {
    runMigrations(db);
    const summary = seedDemoData(db);
    console.log(
      `Seed data simulasi selesai (bahan baru: ${summary.ingredientsSeeded}, menu baru: ${summary.menusSeeded}).`,
    );
  } finally {
    db.close();
  }
}
