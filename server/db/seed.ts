import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase, runImmediateTransaction, type DbClient } from './connection.js';
import { runMigrations } from './migrate.js';
import { seedDemoUsers } from '../services/authService.js';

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

const r = (ingredientCode: string, quantityBase: number) => ({ ingredientCode, quantityBase });

export const DEMO_INGREDIENTS: DemoIngredientSeed[] = [
  // Repeatable acceptance fixture (2,000 g warehouse / 0 g operations)
  {
    code: 'ING-BEANS-01',
    name: 'Biji Kopi House Blend',
    baseUnit: 'g',
    lowStockThreshold: 200,
    warehouseQuantity: 2000,
    operationsQuantity: 0,
  },
  // Full Atas Kota Coffee & Space GoFood simulated catalog ingredients
  {
    code: 'BHN-01',
    name: 'Biji Kopi Espresso Blend',
    baseUnit: 'g',
    lowStockThreshold: 400,
    warehouseQuantity: 12000,
    operationsQuantity: 2500,
  },
  {
    code: 'BHN-02',
    name: 'Biji Kopi Single Origin (V60/Cold Brew)',
    baseUnit: 'g',
    lowStockThreshold: 250,
    warehouseQuantity: 6000,
    operationsQuantity: 1200,
  },
  {
    code: 'ING-MILK-01',
    name: 'Susu Segar UHT',
    baseUnit: 'ml',
    lowStockThreshold: 1500,
    warehouseQuantity: 5000,
    operationsQuantity: 9000,
  },
  {
    code: 'BHN-04',
    name: 'Air Mineral',
    baseUnit: 'ml',
    lowStockThreshold: 2000,
    warehouseQuantity: 60000,
    operationsQuantity: 15000,
  },
  {
    code: 'BHN-05',
    name: 'Gula Aren Cair',
    baseUnit: 'ml',
    lowStockThreshold: 400,
    warehouseQuantity: 12000,
    operationsQuantity: 2500,
  },
  {
    code: 'BHN-06',
    name: 'Sirup Kopi (Hazelnut/Vanilla/Butterscotch/Peppermint)',
    baseUnit: 'ml',
    lowStockThreshold: 300,
    warehouseQuantity: 10000,
    operationsQuantity: 2200,
  },
  {
    code: 'BHN-07',
    name: 'Sirup Rum Non-Alkohol (Havana)',
    baseUnit: 'ml',
    lowStockThreshold: 100,
    warehouseQuantity: 2000,
    operationsQuantity: 135,
  },
  {
    code: 'BHN-08',
    name: 'Madu Murni',
    baseUnit: 'ml',
    lowStockThreshold: 150,
    warehouseQuantity: 4000,
    operationsQuantity: 800,
  },
  {
    code: 'BHN-09',
    name: 'Konsentrat Buah & Citrus (Lemon/Apel/Berry/Mangga)',
    baseUnit: 'ml',
    lowStockThreshold: 400,
    warehouseQuantity: 10000,
    operationsQuantity: 2400,
  },
  {
    code: 'BHN-10',
    name: 'Daun Teh, Mint & Rempah',
    baseUnit: 'g',
    lowStockThreshold: 100,
    warehouseQuantity: 3000,
    operationsQuantity: 600,
  },
  {
    code: 'BHN-11',
    name: 'Bubuk Matcha Jepang',
    baseUnit: 'g',
    lowStockThreshold: 180,
    warehouseQuantity: 4000,
    operationsQuantity: 900,
  },
  {
    code: 'BHN-12',
    name: 'Bubuk Cokelat, Taro & Red Velvet',
    baseUnit: 'g',
    lowStockThreshold: 300,
    warehouseQuantity: 8000,
    operationsQuantity: 1800,
  },
  {
    code: 'BHN-13',
    name: 'Krim Susu & Sea Salt Cheese Foam',
    baseUnit: 'ml',
    lowStockThreshold: 300,
    warehouseQuantity: 8000,
    operationsQuantity: 1800,
  },
  {
    code: 'BHN-14',
    name: 'Selai & Remahan Biscoff / Nutella / Cookies',
    baseUnit: 'g',
    lowStockThreshold: 200,
    warehouseQuantity: 5000,
    operationsQuantity: 1200,
  },
  {
    code: 'ING-CUP-01',
    name: 'Cup & Tutup Minuman',
    baseUnit: 'pcs',
    lowStockThreshold: 40,
    warehouseQuantity: 1200,
    operationsQuantity: 260,
  },
  {
    code: 'BHN-16',
    name: 'Base Cheesecake & Mille Crepe',
    baseUnit: 'pcs',
    lowStockThreshold: 10,
    warehouseQuantity: 180,
    operationsQuantity: 45,
  },
  {
    code: 'BHN-17',
    name: 'Selai & Glaze Cake (Bluberi/Stroberi/Mawar/Choco)',
    baseUnit: 'g',
    lowStockThreshold: 200,
    warehouseQuantity: 4000,
    operationsQuantity: 1000,
  },
  {
    code: 'BHN-18',
    name: 'Kemasan Box & Alat Makan',
    baseUnit: 'pcs',
    lowStockThreshold: 30,
    warehouseQuantity: 800,
    operationsQuantity: 180,
  },
  {
    code: 'BHN-19',
    name: 'Beras & Nasi Putih',
    baseUnit: 'g',
    lowStockThreshold: 1200,
    warehouseQuantity: 30000,
    operationsQuantity: 7200,
  },
  {
    code: 'BHN-20',
    name: 'Pasta Kering (Spaghetti/Fettuccine/Macaroni)',
    baseUnit: 'g',
    lowStockThreshold: 600,
    warehouseQuantity: 15000,
    operationsQuantity: 3600,
  },
  {
    code: 'BHN-21',
    name: 'Daging Sapi, Smoked Beef & Patty',
    baseUnit: 'g',
    lowStockThreshold: 500,
    warehouseQuantity: 12000,
    operationsQuantity: 2800,
  },
  {
    code: 'BHN-22',
    name: 'Dada Ayam & Fillet Dori',
    baseUnit: 'g',
    lowStockThreshold: 700,
    warehouseQuantity: 18000,
    operationsQuantity: 4200,
  },
  {
    code: 'BHN-23',
    name: 'Saus Masak & Sambal (Bulgogi/Matah/Bolognese/Curry)',
    baseUnit: 'ml',
    lowStockThreshold: 500,
    warehouseQuantity: 12000,
    operationsQuantity: 3000,
  },
  {
    code: 'BHN-24',
    name: 'Keju Olahan (Cheddar/Parmesan/Mozzarella)',
    baseUnit: 'g',
    lowStockThreshold: 300,
    warehouseQuantity: 6000,
    operationsQuantity: 1600,
  },
  {
    code: 'BHN-25',
    name: 'Tempe, Tepung & Snack Platter',
    baseUnit: 'g',
    lowStockThreshold: 600,
    warehouseQuantity: 15000,
    operationsQuantity: 3600,
  },
  {
    code: 'BHN-26',
    name: 'Bun Burger, Croissant & Donat',
    baseUnit: 'pcs',
    lowStockThreshold: 12,
    warehouseQuantity: 240,
    operationsQuantity: 60,
  },
];

export const DEMO_MENUS: DemoMenuSeed[] = [
  // Acceptance verification fixture (Rp15.000, 18 g ING-BEANS-01)
  {
    code: 'MNU-AMERICANO-01',
    name: 'Americano Demo',
    category: 'Espresso & Manual Brew',
    priceIdr: 15000,
    recipe: [r('ING-BEANS-01', 18)],
  },

  // 1. Espresso & Manual Brew (GoFood Atas Kota Coffee & Space)
  {
    code: 'ESP-01',
    name: 'Americano',
    category: 'Espresso & Manual Brew',
    priceIdr: 33600,
    recipe: [r('BHN-01', 18), r('BHN-04', 150), r('ING-CUP-01', 1)],
  },
  {
    code: 'ESP-02',
    name: 'Cappuccino (Only Hot)',
    category: 'Espresso & Manual Brew',
    priceIdr: 33600,
    recipe: [r('BHN-01', 18), r('ING-MILK-01', 150), r('ING-CUP-01', 1)],
  },
  {
    code: 'ESP-03',
    name: 'Cafe Latte',
    category: 'Espresso & Manual Brew',
    priceIdr: 33600,
    recipe: [r('BHN-01', 18), r('ING-MILK-01', 180), r('ING-CUP-01', 1)],
  },
  {
    code: 'ESP-04',
    name: 'Manual Brew (V60 / Japanese Iced)',
    category: 'Espresso & Manual Brew',
    priceIdr: 30000,
    recipe: [r('BHN-02', 18), r('BHN-04', 220), r('ING-CUP-01', 1)],
  },
  {
    code: 'ESP-05',
    name: 'Cold Brew',
    category: 'Espresso & Manual Brew',
    priceIdr: 30000,
    recipe: [r('BHN-02', 20), r('BHN-04', 180), r('ING-CUP-01', 1)],
  },

  // 2. Ice Coffee & Signature (GoFood Atas Kota Coffee & Space)
  {
    code: 'ICF-01',
    name: 'Reguler Ice Coffee',
    category: 'Ice Coffee & Signature',
    priceIdr: 26400,
    recipe: [r('BHN-01', 18), r('ING-MILK-01', 120), r('BHN-05', 20), r('ING-CUP-01', 1)],
  },
  {
    code: 'ICF-02',
    name: 'Hazelnut Ice Coffee',
    category: 'Ice Coffee & Signature',
    priceIdr: 30000,
    recipe: [
      r('BHN-01', 18),
      r('ING-MILK-01', 120),
      r('BHN-05', 15),
      r('BHN-06', 15),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'ICF-03',
    name: 'Honey Ice Coffee',
    category: 'Ice Coffee & Signature',
    priceIdr: 30000,
    recipe: [r('BHN-01', 18), r('ING-MILK-01', 120), r('BHN-08', 20), r('ING-CUP-01', 1)],
  },
  {
    code: 'ICF-04',
    name: 'Havana / Rum Ice Coffee',
    category: 'Ice Coffee & Signature',
    priceIdr: 30000,
    recipe: [
      r('BHN-01', 18),
      r('ING-MILK-01', 120),
      r('BHN-05', 15),
      r('BHN-07', 15),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'ICF-05',
    name: 'Vanilla Ice Coffee',
    category: 'Ice Coffee & Signature',
    priceIdr: 30000,
    recipe: [
      r('BHN-01', 18),
      r('ING-MILK-01', 120),
      r('BHN-05', 15),
      r('BHN-06', 15),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'ICF-06',
    name: 'Peppermint Ice Coffee',
    category: 'Ice Coffee & Signature',
    priceIdr: 30000,
    recipe: [r('BHN-01', 18), r('ING-MILK-01', 120), r('BHN-06', 15), r('ING-CUP-01', 1)],
  },
  {
    code: 'ICF-07',
    name: 'Butterscotch Ice Coffee',
    category: 'Ice Coffee & Signature',
    priceIdr: 30000,
    recipe: [
      r('BHN-01', 18),
      r('ING-MILK-01', 120),
      r('BHN-05', 15),
      r('BHN-06', 15),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'ICF-08',
    name: 'Salted Butterscotch Cream Latte',
    category: 'Ice Coffee & Signature',
    priceIdr: 33600,
    recipe: [
      r('BHN-01', 18),
      r('ING-MILK-01', 130),
      r('BHN-06', 15),
      r('BHN-13', 30),
      r('BHN-14', 10),
      r('ING-CUP-01', 1),
    ],
  },

  // 3. Coffee Mocktail (GoFood Atas Kota Coffee & Space)
  {
    code: 'MCK-01',
    name: 'Con Hielo',
    category: 'Coffee Mocktail',
    priceIdr: 33600,
    recipe: [r('BHN-02', 16), r('BHN-04', 120), r('BHN-09', 30), r('ING-CUP-01', 1)],
  },
  {
    code: 'MCK-02',
    name: 'Deep Sea Diva',
    category: 'Coffee Mocktail',
    priceIdr: 33600,
    recipe: [
      r('BHN-02', 16),
      r('BHN-04', 120),
      r('BHN-07', 15),
      r('BHN-09', 25),
      r('BHN-10', 3),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'MCK-03',
    name: 'Cytrus Canella',
    category: 'Coffee Mocktail',
    priceIdr: 33600,
    recipe: [
      r('BHN-02', 16),
      r('BHN-04', 120),
      r('BHN-09', 30),
      r('BHN-10', 4),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'MCK-04',
    name: 'Crimson Night',
    category: 'Coffee Mocktail',
    priceIdr: 33600,
    recipe: [
      r('BHN-02', 16),
      r('BHN-04', 100),
      r('BHN-09', 40),
      r('BHN-10', 3),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'MCK-05',
    name: 'Cold Berry',
    category: 'Coffee Mocktail',
    priceIdr: 33600,
    recipe: [
      r('BHN-02', 16),
      r('BHN-04', 110),
      r('BHN-09', 35),
      r('BHN-10', 3),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'MCK-06',
    name: 'Mango Sunrise',
    category: 'Coffee Mocktail',
    priceIdr: 33600,
    recipe: [r('BHN-02', 16), r('BHN-04', 100), r('BHN-09', 40), r('ING-CUP-01', 1)],
  },

  // 4. Non-Coffee & Blend (GoFood Atas Kota Coffee & Space)
  {
    code: 'NCF-01',
    name: 'Matcha Latte',
    category: 'Non-Coffee & Blend',
    priceIdr: 32400,
    recipe: [r('BHN-11', 12), r('ING-MILK-01', 180), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-02',
    name: 'Matcha Presso',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [r('BHN-11', 12), r('BHN-01', 18), r('ING-MILK-01', 160), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-03',
    name: 'Frosty Matcha',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [r('BHN-11', 14), r('ING-MILK-01', 160), r('BHN-13', 25), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-04',
    name: 'Butterscotch Sea Salt Matcha',
    category: 'Non-Coffee & Blend',
    priceIdr: 38400,
    recipe: [
      r('BHN-11', 12),
      r('ING-MILK-01', 160),
      r('BHN-06', 15),
      r('BHN-13', 30),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'NCF-05',
    name: 'Matcha Cheese',
    category: 'Non-Coffee & Blend',
    priceIdr: 38400,
    recipe: [r('BHN-11', 12), r('ING-MILK-01', 160), r('BHN-13', 35), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-06',
    name: 'Chocolate',
    category: 'Non-Coffee & Blend',
    priceIdr: 32400,
    recipe: [r('BHN-12', 25), r('ING-MILK-01', 180), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-07',
    name: 'Taro Latte',
    category: 'Non-Coffee & Blend',
    priceIdr: 32400,
    recipe: [r('BHN-12', 25), r('ING-MILK-01', 180), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-08',
    name: 'Red Velvet',
    category: 'Non-Coffee & Blend',
    priceIdr: 32400,
    recipe: [r('BHN-12', 25), r('ING-MILK-01', 180), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-09',
    name: 'Red Velvet Cheese',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [r('BHN-12', 25), r('ING-MILK-01', 160), r('BHN-13', 35), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-10',
    name: 'Thikking Chocrumb',
    category: 'Non-Coffee & Blend',
    priceIdr: 38400,
    recipe: [
      r('BHN-12', 25),
      r('ING-MILK-01', 150),
      r('BHN-14', 20),
      r('BHN-06', 10),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'NCF-11',
    name: 'Cinnamon Latte Lotus Biscoff',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [
      r('BHN-01', 18),
      r('ING-MILK-01', 150),
      r('BHN-14', 20),
      r('BHN-10', 2),
      r('ING-CUP-01', 1),
    ],
  },
  {
    code: 'NCF-12',
    name: 'Salted Caramel Macchiato',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [r('ING-MILK-01', 160), r('BHN-06', 20), r('BHN-13', 30), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-13',
    name: 'Cookies n Cream',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [r('ING-MILK-01', 160), r('BHN-14', 25), r('BHN-13', 25), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-14',
    name: 'Happy Strawberry',
    category: 'Non-Coffee & Blend',
    priceIdr: 34800,
    recipe: [r('ING-MILK-01', 150), r('BHN-09', 35), r('BHN-13', 20), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-15',
    name: 'Strawberry Cheese Cake Blend',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [r('ING-MILK-01', 150), r('BHN-09', 30), r('BHN-13', 35), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-16',
    name: 'Nutella Cookies',
    category: 'Non-Coffee & Blend',
    priceIdr: 36000,
    recipe: [r('ING-MILK-01', 150), r('BHN-12', 15), r('BHN-14', 25), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-17',
    name: 'Classic / Fruit Tea',
    category: 'Non-Coffee & Blend',
    priceIdr: 24000,
    recipe: [r('BHN-10', 6), r('BHN-04', 200), r('BHN-09', 20), r('ING-CUP-01', 1)],
  },
  {
    code: 'NCF-18',
    name: 'Mojito Fresh',
    category: 'Non-Coffee & Blend',
    priceIdr: 26400,
    recipe: [r('BHN-04', 200), r('BHN-09', 35), r('BHN-10', 5), r('ING-CUP-01', 1)],
  },

  // 5. Cake & Cheesecake (GoFood Atas Kota Coffee & Space)
  {
    code: 'CAK-01',
    name: 'Brownie Cheese Cake',
    category: 'Cake & Cheesecake',
    priceIdr: 42000,
    recipe: [r('BHN-16', 1), r('BHN-17', 25), r('BHN-18', 1)],
  },
  {
    code: 'CAK-02',
    name: 'Blueberry Cheese Cake',
    category: 'Cake & Cheesecake',
    priceIdr: 42000,
    recipe: [r('BHN-16', 1), r('BHN-17', 25), r('BHN-18', 1)],
  },
  {
    code: 'CAK-03',
    name: 'Lotus Biscoff Cheese Cake',
    category: 'Cake & Cheesecake',
    priceIdr: 42000,
    recipe: [r('BHN-16', 1), r('BHN-14', 25), r('BHN-18', 1)],
  },
  {
    code: 'CAK-04',
    name: 'Matcha Cheese Cake',
    category: 'Cake & Cheesecake',
    priceIdr: 42000,
    recipe: [r('BHN-16', 1), r('BHN-11', 8), r('BHN-18', 1)],
  },
  {
    code: 'CAK-05',
    name: 'Strawberry Bliss Cheesecake',
    category: 'Cake & Cheesecake',
    priceIdr: 42000,
    recipe: [r('BHN-16', 1), r('BHN-17', 25), r('BHN-18', 1)],
  },
  {
    code: 'CAK-06',
    name: 'Midnight Rose Cheesecake',
    category: 'Cake & Cheesecake',
    priceIdr: 42000,
    recipe: [r('BHN-16', 1), r('BHN-17', 30), r('BHN-18', 1)],
  },
  {
    code: 'CAK-07',
    name: 'Peachy Summer Cheesecake',
    category: 'Cake & Cheesecake',
    priceIdr: 42000,
    recipe: [r('BHN-16', 1), r('BHN-17', 25), r('BHN-18', 1)],
  },
  {
    code: 'CAK-08',
    name: 'Red Velvet Mille Crepe',
    category: 'Cake & Cheesecake',
    priceIdr: 36000,
    recipe: [r('BHN-16', 1), r('BHN-12', 10), r('BHN-18', 1)],
  },
  {
    code: 'CAK-09',
    name: 'Biscoff Mille Crepe',
    category: 'Cake & Cheesecake',
    priceIdr: 36000,
    recipe: [r('BHN-16', 1), r('BHN-14', 20), r('BHN-18', 1)],
  },
  {
    code: 'CAK-10',
    name: 'Lava Cake',
    category: 'Cake & Cheesecake',
    priceIdr: 36000,
    recipe: [r('BHN-16', 1), r('BHN-12', 15), r('BHN-17', 20), r('BHN-18', 1)],
  },

  // 6. Main Course & Snack (GoFood Atas Kota Coffee & Space)
  {
    code: 'FOD-01',
    name: 'Beef Bulgogi Rice Bowl',
    category: 'Main Course & Snack',
    priceIdr: 38400,
    recipe: [r('BHN-19', 180), r('BHN-21', 110), r('BHN-23', 45), r('BHN-18', 1)],
  },
  {
    code: 'FOD-02',
    name: 'Chicken Sambal Matah',
    category: 'Main Course & Snack',
    priceIdr: 33600,
    recipe: [r('BHN-19', 180), r('BHN-22', 120), r('BHN-23', 40), r('BHN-18', 1)],
  },
  {
    code: 'FOD-03',
    name: 'Dori Sambal Matah',
    category: 'Main Course & Snack',
    priceIdr: 36000,
    recipe: [r('BHN-19', 180), r('BHN-22', 120), r('BHN-23', 40), r('BHN-18', 1)],
  },
  {
    code: 'FOD-04',
    name: 'Chicken Salted Egg',
    category: 'Main Course & Snack',
    priceIdr: 36000,
    recipe: [r('BHN-19', 180), r('BHN-22', 120), r('BHN-23', 45), r('BHN-18', 1)],
  },
  {
    code: 'FOD-05',
    name: 'Chicken Black Pepper',
    category: 'Main Course & Snack',
    priceIdr: 34800,
    recipe: [r('BHN-19', 180), r('BHN-22', 120), r('BHN-23', 45), r('BHN-18', 1)],
  },
  {
    code: 'FOD-06',
    name: 'Chicken Teriyaki',
    category: 'Main Course & Snack',
    priceIdr: 34800,
    recipe: [r('BHN-19', 180), r('BHN-22', 120), r('BHN-23', 45), r('BHN-18', 1)],
  },
  {
    code: 'FOD-07',
    name: 'Curry Rice',
    category: 'Main Course & Snack',
    priceIdr: 36000,
    recipe: [r('BHN-19', 180), r('BHN-22', 110), r('BHN-23', 60), r('BHN-18', 1)],
  },
  {
    code: 'FOD-08',
    name: 'Fried Rice',
    category: 'Main Course & Snack',
    priceIdr: 30000,
    recipe: [r('BHN-19', 200), r('BHN-22', 80), r('BHN-23', 30), r('BHN-18', 1)],
  },
  {
    code: 'FOD-09',
    name: 'Fettuccine Carbonara',
    category: 'Main Course & Snack',
    priceIdr: 38400,
    recipe: [
      r('BHN-20', 120),
      r('BHN-21', 50),
      r('BHN-13', 60),
      r('BHN-24', 30),
      r('BHN-18', 1),
    ],
  },
  {
    code: 'FOD-10',
    name: 'Spaghetti Bolognese',
    category: 'Main Course & Snack',
    priceIdr: 36000,
    recipe: [
      r('BHN-20', 120),
      r('BHN-21', 70),
      r('BHN-23', 60),
      r('BHN-24', 20),
      r('BHN-18', 1),
    ],
  },
  {
    code: 'FOD-11',
    name: 'Spaghetti Aglio E Olio (Tuna)',
    category: 'Main Course & Snack',
    priceIdr: 38400,
    recipe: [r('BHN-20', 120), r('BHN-22', 80), r('BHN-23', 25), r('BHN-18', 1)],
  },
  {
    code: 'FOD-12',
    name: 'Baked Mac And Four Cheese',
    category: 'Main Course & Snack',
    priceIdr: 45600,
    recipe: [
      r('BHN-20', 120),
      r('BHN-21', 60),
      r('BHN-24', 60),
      r('BHN-13', 40),
      r('BHN-18', 1),
    ],
  },
  {
    code: 'FOD-13',
    name: 'Signature Atas Kota Burger',
    category: 'Main Course & Snack',
    priceIdr: 45600,
    recipe: [
      r('BHN-26', 1),
      r('BHN-21', 120),
      r('BHN-24', 35),
      r('BHN-25', 80),
      r('BHN-23', 25),
      r('BHN-18', 1),
    ],
  },
  {
    code: 'FOD-14',
    name: 'Mendoan',
    category: 'Main Course & Snack',
    priceIdr: 24000,
    recipe: [r('BHN-25', 160), r('BHN-23', 20), r('BHN-18', 1)],
  },
  {
    code: 'FOD-15',
    name: 'Mix Platter',
    category: 'Main Course & Snack',
    priceIdr: 36000,
    recipe: [r('BHN-25', 220), r('BHN-23', 30), r('BHN-18', 1)],
  },
  {
    code: 'FOD-16',
    name: 'Donat',
    category: 'Main Course & Snack',
    priceIdr: 24000,
    recipe: [r('BHN-26', 1), r('BHN-17', 15), r('BHN-18', 1)],
  },
  {
    code: 'FOD-17',
    name: 'Croissant',
    category: 'Main Course & Snack',
    priceIdr: 28800,
    recipe: [r('BHN-26', 1), r('BHN-18', 1)],
  },
];

/**
 * Idempotent demo seed. Uses INSERT OR IGNORE so re-running never doubles
 * or overwrites existing balances.
 */
export async function seedDemoData(db: DbClient): Promise<{
  ingredientsSeeded: number;
  menusSeeded: number;
}> {
  const now = new Date().toISOString();
  let ingredientsSeeded = 0;
  let menusSeeded = 0;

  await runImmediateTransaction(db, async (tx) => {
    const ingredientIds = new Map<string, number>();

    for (const item of DEMO_INGREDIENTS) {
      const res = await tx.run(
        `
        INSERT OR IGNORE INTO ingredients (code, name, base_unit, low_stock_threshold, created_at)
        VALUES (?, ?, ?, ?, ?)
        `,
        item.code,
        item.name,
        item.baseUnit,
        item.lowStockThreshold,
        now,
      );
      if (res.changes > 0) {
        ingredientsSeeded += 1;
      }
      const row = (await tx.get<{ id: number }>(
        'SELECT id FROM ingredients WHERE code = ?',
        item.code,
      ))!;
      ingredientIds.set(item.code, row.id);

      await tx.run(
        `
        INSERT OR IGNORE INTO inventory_balances (ingredient_id, location, quantity, updated_at)
        VALUES (?, ?, ?, ?)
        `,
        row.id,
        'warehouse',
        item.warehouseQuantity,
        now,
      );
      await tx.run(
        `
        INSERT OR IGNORE INTO inventory_balances (ingredient_id, location, quantity, updated_at)
        VALUES (?, ?, ?, ?)
        `,
        row.id,
        'operations',
        item.operationsQuantity,
        now,
      );
    }

    for (const menu of DEMO_MENUS) {
      const res = await tx.run(
        `
        INSERT OR IGNORE INTO menu_items (code, name, category, price_idr, is_active, created_at)
        VALUES (?, ?, ?, ?, 1, ?)
        `,
        menu.code,
        menu.name,
        menu.category,
        menu.priceIdr,
        now,
      );
      if (res.changes > 0) {
        menusSeeded += 1;
      }
      const menuRow = (await tx.get<{ id: number }>(
        'SELECT id FROM menu_items WHERE code = ?',
        menu.code,
      ))!;
      for (const line of menu.recipe) {
        const ingredientId = ingredientIds.get(line.ingredientCode);
        if (!ingredientId) {
          throw new Error(`Kode bahan resep tidak ditemukan: ${line.ingredientCode}`);
        }
        await tx.run(
          `
          INSERT OR IGNORE INTO recipe_lines (menu_item_id, ingredient_id, quantity_base)
          VALUES (?, ?, ?)
          `,
          menuRow.id,
          ingredientId,
          line.quantityBase,
        );
      }
    }

    await seedDemoUsers(tx, now);
  });

  return { ingredientsSeeded, menusSeeded };
}

/**
 * Resets all simulated operational demo records back to the pristine initial balances
 * while preserving user accounts and active sessions.
 */
export async function resetDemoDatabase(db: DbClient): Promise<{
  ingredientsSeeded: number;
  menusSeeded: number;
}> {
  await runImmediateTransaction(db, async (tx) => {
    await tx.execMultiple(`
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
      DELETE FROM sqlite_sequence WHERE name NOT IN ('users', 'sessions');
    `);
  });

  return seedDemoData(db);
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  void (async () => {
    const db = openDatabase();
    try {
      await runMigrations(db);
      const summary = await seedDemoData(db);
      console.log(
        `Seed data simulasi selesai (bahan baru: ${summary.ingredientsSeeded}, menu baru: ${summary.menusSeeded}).`,
      );
    } finally {
      db.close();
    }
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
