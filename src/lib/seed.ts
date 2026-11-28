import { db, COLLECTIONS, isFirebaseConfigured } from './firebase';
import { doc, setDoc } from 'firebase/firestore';
import { InventoryItem, ServiceOrder, DigitalWarranty, StockOpname } from '@/types';

export const INITIAL_SEED_INVENTORY: InventoryItem[] = [
  {
    id: 'inv-bat-13p',
    sku: 'BAT-IP13P-ORIG',
    name: 'Baterai iPhone 13 Pro Original High Capacity',
    category: 'battery',
    compatibleDevices: ['iPhone 13 Pro'],
    purchasePrice: 195000,
    sellingPrice: 384000,
    stockQty: 14,
    minStockAlert: 5,
    supplierName: 'Apple Parts Hub Bandung',
    outletId: 'outlet_tasikmalaya',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'inv-scr-12',
    sku: 'SCR-IP12-OLED',
    name: 'Layar Retina OLED iPhone 12 (TrueTone Ready)',
    category: 'screen',
    compatibleDevices: ['iPhone 12'],
    purchasePrice: 480000,
    sellingPrice: 890000,
    stockQty: 3,
    minStockAlert: 5,
    supplierName: 'Jakarta Display Specialist',
    outletId: 'outlet_tasikmalaya',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'inv-faceid-11',
    sku: 'MOD-IP11-TRUEDEPTH',
    name: 'Modul Prisma Sensor Face ID iPhone 11',
    category: 'ic_chip',
    compatibleDevices: ['iPhone 11'],
    purchasePrice: 180000,
    sellingPrice: 499000,
    stockQty: 8,
    minStockAlert: 3,
    supplierName: 'Shenzhen Micro Electronics',
    outletId: 'outlet_tasikmalaya',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'inv-gls-13',
    sku: 'GLS-IP13-BACK',
    name: 'Backglass Laser Cut iPhone 13 Series',
    category: 'housing',
    compatibleDevices: ['iPhone 13', 'iPhone 13 Pro'],
    purchasePrice: 65000,
    sellingPrice: 275000,
    stockQty: 18,
    minStockAlert: 5,
    supplierName: 'Laser Glass Tech Jakarta',
    outletId: 'outlet_tasikmalaya',
    updatedAt: new Date().toISOString(),
  },
];

export async function seedInitialData() {
  if (!isFirebaseConfigured) {
    console.log('[Seed] Firebase is not yet configured with production credentials. Skipping remote seed.');
    return { success: false, message: 'Firebase not configured' };
  }

  try {
    for (const item of INITIAL_SEED_INVENTORY) {
      const ref = doc(db, COLLECTIONS.INVENTORY, item.id);
      await setDoc(ref, item);
    }
    console.log('[Seed] Successfully seeded initial inventory to Firestore.');
    return { success: true };
  } catch (error) {
    console.error('[Seed] Error seeding Firestore:', error);
    return { success: false, error };
  }
}
