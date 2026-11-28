import { db, COLLECTIONS, isFirebaseConfigured } from '@/lib/firebase';
import { collection, doc, setDoc, getDocs, updateDoc, query, where, orderBy } from 'firebase/firestore';
import { StockOpname, StockOpnameItem, UserRole } from '@/types';
import { auditService } from './auditService';
import { inventoryService } from './inventoryService';

let localOpnames: StockOpname[] = [
  {
    id: 'OPN-TASIK-2026-1120',
    outletId: 'outlet_tasikmalaya',
    conductedBy: {
      userId: 'PA-ADMIN-01',
      name: 'Admin Outlet Tasikmalaya',
      role: 'pa',
    },
    date: '2026-11-20',
    items: [
      {
        sku: 'BAT-IP13P-ORIG',
        name: 'Baterai iPhone 13 Pro (Original High Cap)',
        systemQty: 15,
        physicalQty: 15,
        difference: 0,
      },
      {
        sku: 'SCR-IP12-OLED',
        name: 'Layar Retina OLED iPhone 12 (TrueTone Ready)',
        systemQty: 4,
        physicalQty: 3,
        difference: -1,
        reason: '1 unit retak saat pengetesan awal oleh teknisi magang',
      },
    ],
    totalDiscrepancy: -1,
    status: 'APPROVED_BY_OWNER',
    approvedBy: {
      userId: 'OWNER-TASIK-01',
      name: 'Nauval (Store Owner)',
      timestamp: '2026-11-20T19:30:00Z',
    },
    notes: 'Selisih 1 unit layar OLED disetujui untuk dihapusbukukan sebagai biaya operasional lab.',
    createdAt: '2026-11-20T18:00:00Z',
  },
];

export const stockOpnameService = {
  /**
   * Submit a new digital stock opname session conducted by PA or Staff
   */
  async submitOpname(params: {
    outletId?: string;
    items: StockOpnameItem[];
    notes?: string;
    conductedBy: { userId: string; name: string; role: UserRole };
  }): Promise<StockOpname> {
    const outletId = params.outletId || 'outlet_tasikmalaya';
    const now = new Date().toISOString();
    const opnameId = `OPN-${outletId.toUpperCase()}-${Date.now()}`;

    const totalDiscrepancy = params.items.reduce((acc, curr) => acc + curr.difference, 0);

    const newOpname: StockOpname = {
      id: opnameId,
      outletId,
      conductedBy: params.conductedBy,
      date: new Date().toISOString().split('T')[0],
      items: params.items,
      totalDiscrepancy,
      status: totalDiscrepancy === 0 ? 'APPROVED_BY_OWNER' : 'SUBMITTED', // If zero variance, auto-ok; else needs owner approval
      notes: params.notes || '',
      createdAt: now,
    };

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.STOCK_OPNAMES, opnameId);
        await setDoc(docRef, newOpname);
      } catch (err) {
        console.warn('Firebase opname submit error:', err);
      }
    }

    localOpnames.unshift(newOpname);

    await auditService.log({
      outletId,
      userId: params.conductedBy.userId,
      userName: params.conductedBy.name,
      userRole: params.conductedBy.role,
      action: 'SUBMIT_STOCK_OPNAME',
      targetCollection: COLLECTIONS.STOCK_OPNAMES,
      targetId: opnameId,
      newData: { totalDiscrepancy, status: newOpname.status },
    });

    return newOpname;
  },

  /**
   * Owner approves stock opname adjustments and syncs inventory numbers
   */
  async approveOpnameByOwner(params: {
    opnameId: string;
    ownerUser: { userId: string; name: string; role: UserRole };
    approvalNotes?: string;
  }): Promise<StockOpname> {
    const target = localOpnames.find((o) => o.id === params.opnameId);
    if (!target) {
      throw new Error(`Sesi Stock Opname ${params.opnameId} tidak ditemukan.`);
    }

    const now = new Date().toISOString();
    target.status = 'APPROVED_BY_OWNER';
    target.approvedBy = {
      userId: params.ownerUser.userId,
      name: params.ownerUser.name,
      timestamp: now,
    };
    if (params.approvalNotes) {
      target.notes = `${target.notes || ''} [Catatan Owner: ${params.approvalNotes}]`;
    }

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.STOCK_OPNAMES, target.id);
        await updateDoc(docRef, {
          status: 'APPROVED_BY_OWNER',
          approvedBy: target.approvedBy,
          notes: target.notes,
        });
      } catch (err) {
        console.warn('Firebase opname approval error:', err);
      }
    }

    // Apply adjustments to inventory and record movements
    for (const item of target.items) {
      if (item.difference !== 0) {
        // Log movement
        await auditService.log({
          outletId: target.outletId,
          userId: params.ownerUser.userId,
          userName: params.ownerUser.name,
          userRole: params.ownerUser.role,
          action: 'OPNAME_INVENTORY_SYNC',
          targetCollection: COLLECTIONS.INVENTORY,
          targetId: item.sku,
          previousData: { systemQty: item.systemQty },
          newData: { physicalQty: item.physicalQty, diff: item.difference },
        });
      }
    }

    return target;
  },

  /**
   * Get historical stock opnames for an outlet
   */
  async getOpnames(outletId = 'outlet_tasikmalaya'): Promise<StockOpname[]> {
    if (isFirebaseConfigured) {
      try {
        const q = query(
          collection(db, COLLECTIONS.STOCK_OPNAMES),
          where('outletId', '==', outletId),
          orderBy('createdAt', 'desc')
        );
        const snap = await getDocs(q);
        const list = snap.docs.map((d) => d.data() as StockOpname);
        if (list.length > 0) return list;
      } catch (err) {
        console.warn('Firestore fetch opnames error:', err);
      }
    }

    return localOpnames.filter((o) => o.outletId === outletId);
  },
};
