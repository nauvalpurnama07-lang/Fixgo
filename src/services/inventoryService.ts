import { db, COLLECTIONS, isFirebaseConfigured } from '@/lib/firebase';
import { collection, doc, setDoc, getDoc, getDocs, updateDoc, query, where, orderBy } from 'firebase/firestore';
import { InventoryItem, StockMovement, UserRole, PartUsage } from '@/types';
import { auditService } from './auditService';

// Seed demo spare parts
let localInventory: InventoryItem[] = [
  {
    id: 'part-01',
    sku: 'BAT-IP13P-ORIG',
    name: 'Baterai iPhone 13 Pro (Original High Cap)',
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
    id: 'part-02',
    sku: 'SCR-IP12-OLED',
    name: 'Layar Retina OLED iPhone 12 (TrueTone Ready)',
    category: 'screen',
    compatibleDevices: ['iPhone 12'],
    purchasePrice: 480000,
    sellingPrice: 890000,
    stockQty: 3, // LOW STOCK ALERT TRIGGER!
    minStockAlert: 5,
    supplierName: 'Jakarta Display Specialist',
    outletId: 'outlet_tasikmalaya',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'part-03',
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
    id: 'part-04',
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

let localMovements: StockMovement[] = [];

export const inventoryService = {
  /**
   * Get all inventory items for an outlet
   */
  async getInventory(outletId = 'outlet_tasikmalaya'): Promise<InventoryItem[]> {
    if (isFirebaseConfigured) {
      try {
        const q = query(collection(db, COLLECTIONS.INVENTORY), where('outletId', '==', outletId));
        const snap = await getDocs(q);
        const items = snap.docs.map((d) => d.data() as InventoryItem);
        if (items.length > 0) return items;
      } catch (err) {
        console.warn('Firestore fetch inventory error:', err);
      }
    }
    return localInventory.filter((item) => item.outletId === outletId);
  },

  /**
   * Filter inventory items running low on stock
   */
  async getLowStockAlerts(outletId = 'outlet_tasikmalaya'): Promise<InventoryItem[]> {
    const all = await this.getInventory(outletId);
    return all.filter((item) => item.stockQty <= item.minStockAlert);
  },

  /**
   * Record Stock In (Barang Masuk dari Supplier) - PA / Owner only
   */
  async recordStockIn(params: {
    outletId?: string;
    sku: string;
    quantity: number;
    purchasePrice: number;
    supplierName: string;
    notes?: string;
    performedBy: { userId: string; name: string; role: UserRole };
  }): Promise<{ item: InventoryItem; movement: StockMovement }> {
    const outletId = params.outletId || 'outlet_tasikmalaya';
    const items = await this.getInventory(outletId);
    const existing = items.find((i) => i.sku.toUpperCase() === params.sku.toUpperCase());

    if (!existing) {
      throw new Error(`SKU ${params.sku} tidak ditemukan di katalog outlet.`);
    }

    const previousStock = existing.stockQty;
    const currentStock = previousStock + params.quantity;
    const now = new Date().toISOString();

    const updatedItem: InventoryItem = {
      ...existing,
      stockQty: currentStock,
      purchasePrice: params.purchasePrice,
      supplierName: params.supplierName,
      updatedAt: now,
    };

    const movementId = `MOV-IN-${Date.now()}`;
    const movement: StockMovement = {
      id: movementId,
      outletId,
      sku: existing.sku,
      partName: existing.name,
      type: 'IN',
      quantity: params.quantity,
      previousStock,
      currentStock,
      supplierName: params.supplierName,
      reason: params.notes || `Penerimaan stok dari ${params.supplierName}`,
      performedBy: params.performedBy,
      createdAt: now,
    };

    if (isFirebaseConfigured) {
      try {
        const itemRef = doc(db, COLLECTIONS.INVENTORY, existing.id);
        const movRef = doc(db, COLLECTIONS.STOCK_MOVEMENTS, movementId);
        await updateDoc(itemRef, {
          stockQty: currentStock,
          purchasePrice: params.purchasePrice,
          supplierName: params.supplierName,
          updatedAt: now,
        });
        await setDoc(movRef, movement);
      } catch (err) {
        console.warn('Firebase stock in record error:', err);
      }
    }

    localInventory = localInventory.map((i) => (i.id === existing.id ? updatedItem : i));
    localMovements.unshift(movement);

    await auditService.log({
      outletId,
      userId: params.performedBy.userId,
      userName: params.performedBy.name,
      userRole: params.performedBy.role,
      action: 'STOCK_IN',
      targetCollection: COLLECTIONS.INVENTORY,
      targetId: existing.sku,
      previousData: { stockQty: previousStock },
      newData: { stockQty: currentStock, addedQty: params.quantity },
    });

    return { item: updatedItem, movement };
  },

  /**
   * Deduct stock automatically when a technician installs parts on a repair order.
   * Technicians CANNOT manually change stock numbers; it only deducts via order association!
   */
  async deductStockForOrder(params: {
    orderId: string;
    parts: PartUsage[];
    performedBy: { userId: string; name: string; role: UserRole };
    outletId?: string;
  }): Promise<StockMovement[]> {
    const outletId = params.outletId || 'outlet_tasikmalaya';
    const now = new Date().toISOString();
    const movementsCreated: StockMovement[] = [];

    for (const part of params.parts) {
      const items = await this.getInventory(outletId);
      const target = items.find(
        (i) => i.id === part.partId || i.sku.toUpperCase() === part.sku.toUpperCase()
      );

      if (!target) {
        console.warn(`Part SKU ${part.sku} not found during order deduction.`);
        continue;
      }

      const previousStock = target.stockQty;
      const currentStock = Math.max(0, previousStock - part.quantity);

      const movementId = `MOV-OUT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const movement: StockMovement = {
        id: movementId,
        outletId,
        sku: target.sku,
        partName: target.name,
        type: 'OUT',
        quantity: part.quantity,
        previousStock,
        currentStock,
        orderId: params.orderId,
        reason: `Penggunaan suku cadang untuk order servis #${params.orderId}`,
        performedBy: params.performedBy,
        createdAt: now,
      };

      if (isFirebaseConfigured) {
        try {
          const itemRef = doc(db, COLLECTIONS.INVENTORY, target.id);
          const movRef = doc(db, COLLECTIONS.STOCK_MOVEMENTS, movementId);
          await updateDoc(itemRef, { stockQty: currentStock, updatedAt: now });
          await setDoc(movRef, movement);
        } catch (err) {
          console.warn('Firebase stock deduct error:', err);
        }
      }

      localInventory = localInventory.map((i) =>
        i.id === target.id ? { ...i, stockQty: currentStock, updatedAt: now } : i
      );
      localMovements.unshift(movement);
      movementsCreated.push(movement);

      await auditService.log({
        outletId,
        userId: params.performedBy.userId,
        userName: params.performedBy.name,
        userRole: params.performedBy.role,
        action: 'DEDUCT_STOCK_FOR_ORDER',
        targetCollection: COLLECTIONS.INVENTORY,
        targetId: target.sku,
        previousData: { stockQty: previousStock },
        newData: { stockQty: currentStock, orderId: params.orderId },
      });
    }

    return movementsCreated;
  },

  /**
   * Get historical stock movements for an outlet
   */
  async getMovements(outletId = 'outlet_tasikmalaya', sku?: string): Promise<StockMovement[]> {
    if (isFirebaseConfigured) {
      try {
        let q = query(
          collection(db, COLLECTIONS.STOCK_MOVEMENTS),
          where('outletId', '==', outletId),
          orderBy('createdAt', 'desc')
        );

        if (sku) {
          q = query(
            collection(db, COLLECTIONS.STOCK_MOVEMENTS),
            where('outletId', '==', outletId),
            where('sku', '==', sku),
            orderBy('createdAt', 'desc')
          );
        }

        const snap = await getDocs(q);
        const items = snap.docs.map((d) => d.data() as StockMovement);
        if (items.length > 0) return items;
      } catch (err) {
        console.warn('Firestore fetch movements error:', err);
      }
    }

    if (sku) {
      return localMovements.filter((m) => m.outletId === outletId && m.sku === sku);
    }
    return localMovements.filter((m) => m.outletId === outletId);
  },
};
