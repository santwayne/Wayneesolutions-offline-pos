/**
 * Demo data for showing the product: a small restaurant/cafe menu, tables and three users.
 * Run once on an empty database:  npm run seed:demo -w apps/local-api
 * Users: admin / admin12345 (PIN 1111), ravi (cashier) / cashier123 (PIN 2222), owner / owner12345
 */
import { loadConfig } from '../config';
import { openDatabase } from '../db/database';
import { createLogger } from '../lib/logger';
import type { AppContext } from '../context';
import { createUser, hasAnyAdmin, loadOrCreateJwtSecret } from '../services/auth';
import { createProduct, upsertCategory, upsertTable, adjustStock } from '../services/catalog';
import { setSetting } from '../services/settings';

const config = loadConfig();
const ctx: AppContext = { config, db: openDatabase(config.dbFile), logger: createLogger(null), jwtSecret: loadOrCreateJwtSecret(config.jwtSecretFile) };
if (hasAnyAdmin(ctx)) {
  console.log('Database already set up — demo seed skipped.');
  process.exit(0);
}
const adminId = createUser(ctx, { username: 'admin', displayName: 'Manager', password: 'admin12345', pin: '1111', role: 'admin' }, null);
createUser(ctx, { username: 'ravi', displayName: 'Ravi', password: 'cashier123', pin: '2222', role: 'cashier' }, adminId);
createUser(ctx, { username: 'owner', displayName: 'Owner', password: 'owner12345', role: 'owner' }, adminId);
const actor = { id: adminId, username: 'admin', displayName: 'Manager', role: 'admin' as const, deviceId: null };
setSetting(ctx, 'business_name', 'Demo Cafe & Restaurant');
setSetting(ctx, 'business_address', 'Main Road, Ludhiana');
setSetting(ctx, 'setup_complete', '1');

const menu: Record<string, [string, number, boolean?][]> = {
  'Snacks': [['Samosa (1 pc)', 1800], ['Paneer Tikka', 32000], ['French Fries', 14000], ['Spring Roll', 14000]],
  'Main Course': [['Dal Makhani', 22000], ['Shahi Paneer', 26000], ['Kadhai Paneer', 27000], ['Veg Thali', 20000]],
  'Breads': [['Tandoori Roti', 2000], ['Butter Naan', 8000], ['Lachha Paratha', 6000]],
  'Chinese': [['Veg Noodles', 22000], ['Veg Manchurian', 22000], ['Chilli Paneer', 28000]],
  'Beverages': [['Sweet Lassi', 4000, true], ['Cold Drink', 4000, true], ['Masala Chai', 3000], ['Cold Coffee', 9000]],
  'Desserts': [['Gulab Jamun (1 pc)', 2000, true], ['Rasmalai (1 pc)', 4000, true]],
};
let sort = 0;
for (const [cat, items] of Object.entries(menu)) {
  const cid = upsertCategory(ctx, actor, { name: cat, sort: sort++ });
  for (const [name, price, stock] of items) {
    const pid = createProduct(ctx, actor, { name, categoryId: cid, sellingPrice: price, taxRate: 500, trackStock: !!stock, lowStockLevel: stock ? 10 : 0, hsn: '996331' });
    if (stock) adjustStock(ctx, actor, { productId: pid, qtyDelta: 100, type: 'opening', note: 'Opening stock' });
  }
}
for (let i = 1; i <= 8; i++) upsertTable(ctx, { name: `T${i}`, area: i <= 6 ? 'Main' : 'Family' });
console.log('Demo data created in', config.dbFile);
