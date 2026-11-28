import { db, COLLECTIONS, isFirebaseConfigured } from '@/lib/firebase';
import { collection, doc, setDoc, getDoc, getDocs, updateDoc, query, where, orderBy } from 'firebase/firestore';
import { ServiceOrder, ServiceStatus, UserRole } from '@/types';
import { auditService } from './auditService';

// In-memory demo fallback for development / offline mode
let localOrdersCache: ServiceOrder[] = [
  {
    id: 'FXG-TASIK-2026-0849',
    outletId: 'outlet_tasikmalaya',
    customerName: 'Ahmad Fauzi',
    customerPhone: '081234567890',
    deviceModel: 'iPhone 13 Pro (128GB)',
    selectedService: 'Ganti Baterai Original High Capacity',
    issueDescription: 'Baterai drop cepat di 20%, kesehatan baterai 74%.',
    warrantyTierMonths: 18,
    status: 'IN_PROGRESS',
    estimatedCost: 484000,
    finalCost: 484000,
    assignedTechnicianId: 'TECH-TASIK-02',
    assignedTechnicianName: 'Rian (Teknisi Lab)',
    inspectionNotes: 'Residu lem lama dibersihkan. Sel baru siap dipasang.',
    partsUsed: [
      {
        partId: 'part-01',
        sku: 'BAT-IP13P-ORIG',
        name: 'Baterai Original iPhone 13 Pro',
        quantity: 1,
        unitPrice: 350000,
      },
    ],
    createdAt: new Date(Date.now() - 7200000).toISOString(),
    updatedAt: new Date(Date.now() - 1800000).toISOString(),
  },
  {
    id: 'FXG-TASIK-2026-1102',
    outletId: 'outlet_tasikmalaya',
    customerName: 'Siti Rahmawati',
    customerPhone: '085711223344',
    deviceModel: 'iPhone 12 (64GB)',
    selectedService: 'Ganti Layar Retina OLED + TrueTone',
    issueDescription: 'Layar retak sudut kanan bawah, ghost touch.',
    warrantyTierMonths: 12,
    status: 'WAITING_INSPECTION',
    estimatedCost: 890000,
    finalCost: 890000,
    createdAt: new Date(Date.now() - 14400000).toISOString(),
    updatedAt: new Date(Date.now() - 14400000).toISOString(),
  },
  {
    id: 'FXG-TASIK-2026-1405',
    outletId: 'outlet_tasikmalaya',
    customerName: 'Budi Santoso',
    customerPhone: '081388990011',
    deviceModel: 'iPhone 11 (128GB)',
    selectedService: 'Service Sensor Face ID',
    issueDescription: 'Face ID mati setelah kena air hujan.',
    warrantyTierMonths: 12,
    status: 'QUALITY_CONTROL',
    estimatedCost: 499000,
    finalCost: 499000,
    assignedTechnicianId: 'TECH-TASIK-02',
    assignedTechnicianName: 'Rian (Teknisi Lab)',
    warrantyCode: 'WRN-TASIK-2611-0941',
    paymentMethod: 'QRIS',
    paidAt: new Date(Date.now() - 3600000).toISOString(),
    createdAt: new Date(Date.now() - 28800000).toISOString(),
    updatedAt: new Date(Date.now() - 3600000).toISOString(),
  },
];

export const orderService = {
  /**
   * Generates a unique, standardized Order ID
   * Format: FXG-TASIK-YYYY-XXXX
   */
  generateOrderId(outletPrefix = 'TASIK'): string {
    const year = new Date().getFullYear();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `FXG-${outletPrefix}-${year}-${randomSuffix}`;
  },

  /**
   * Create a new service order (from customer website booking or walk-in POS)
   */
  async createOrder(params: {
    outletId?: string;
    customerName: string;
    customerPhone: string;
    deviceModel: string;
    issueDescription: string;
    selectedService: string;
    warrantyTierMonths?: number;
    estimatedCost: number;
    createdBy?: { userId: string; name: string; role: UserRole };
  }): Promise<ServiceOrder> {
    const now = new Date().toISOString();
    const orderId = this.generateOrderId();
    const outletId = params.outletId || 'outlet_tasikmalaya';

    const newOrder: ServiceOrder = {
      id: orderId,
      outletId,
      customerName: params.customerName.trim(),
      customerPhone: params.customerPhone.trim(),
      deviceModel: params.deviceModel,
      issueDescription: params.issueDescription,
      selectedService: params.selectedService,
      warrantyTierMonths: params.warrantyTierMonths || 12,
      status: 'ORDER_RECEIVED',
      estimatedCost: params.estimatedCost,
      finalCost: params.estimatedCost,
      createdAt: now,
      updatedAt: now,
    };

    if (isFirebaseConfigured) {
      try {
        const orderRef = doc(db, COLLECTIONS.ORDERS, orderId);
        await setDoc(orderRef, newOrder);
      } catch (err) {
        console.warn('Firebase order creation failed, caching locally:', err);
      }
    }

    localOrdersCache.unshift(newOrder);

    // Audit log
    await auditService.log({
      outletId,
      userId: params.createdBy?.userId || 'GUEST_WEB',
      userName: params.createdBy?.name || params.customerName,
      userRole: params.createdBy?.role || 'customer',
      action: 'CREATE_ORDER',
      targetCollection: COLLECTIONS.ORDERS,
      targetId: orderId,
      newData: newOrder as unknown as Record<string, unknown>,
    });

    return newOrder;
  },

  /**
   * Get single order by ID
   */
  async getOrderById(orderId: string): Promise<ServiceOrder | null> {
    const cleanId = orderId.trim().toUpperCase();

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.ORDERS, cleanId);
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          return snap.data() as ServiceOrder;
        }
      } catch (err) {
        console.warn('Firestore fetch order error:', err);
      }
    }

    const localMatch = localOrdersCache.find(
      (o) => o.id.toUpperCase() === cleanId || o.id.toUpperCase().includes(cleanId)
    );
    return localMatch || null;
  },

  /**
   * Get all orders for an outlet (with optional role-based filtering)
   */
  async getOrders(outletId = 'outlet_tasikmalaya', technicianId?: string): Promise<ServiceOrder[]> {
    if (isFirebaseConfigured) {
      try {
        let q = query(
          collection(db, COLLECTIONS.ORDERS),
          where('outletId', '==', outletId),
          orderBy('createdAt', 'desc')
        );

        if (technicianId) {
          q = query(
            collection(db, COLLECTIONS.ORDERS),
            where('outletId', '==', outletId),
            where('assignedTechnicianId', '==', technicianId),
            orderBy('createdAt', 'desc')
          );
        }

        const snap = await getDocs(q);
        const orders = snap.docs.map((d) => d.data() as ServiceOrder);
        if (orders.length > 0) return orders;
      } catch (err) {
        console.warn('Firestore getOrders failed, using local orders cache:', err);
      }
    }

    if (technicianId) {
      return localOrdersCache.filter((o) => o.assignedTechnicianId === technicianId);
    }
    return localOrdersCache;
  },

  /**
   * Update status of an order along the 9-stage pipeline
   */
  async updateStatus(
    orderId: string,
    newStatus: ServiceStatus,
    user: { userId: string; name: string; role: UserRole },
    notes?: string
  ): Promise<ServiceOrder | null> {
    const existing = await this.getOrderById(orderId);
    if (!existing) return null;

    const previousStatus = existing.status;
    const now = new Date().toISOString();

    const updatedData: Partial<ServiceOrder> = {
      status: newStatus,
      updatedAt: now,
    };

    if (notes) {
      updatedData.inspectionNotes = notes;
    }

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.ORDERS, existing.id);
        await updateDoc(docRef, updatedData);
      } catch (err) {
        console.warn('Firebase status update failed:', err);
      }
    }

    // Update in-memory
    const updatedOrder: ServiceOrder = { ...existing, ...updatedData };
    localOrdersCache = localOrdersCache.map((o) => (o.id === existing.id ? updatedOrder : o));

    // Record audit
    await auditService.log({
      outletId: existing.outletId,
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'UPDATE_ORDER_STATUS',
      targetCollection: COLLECTIONS.ORDERS,
      targetId: existing.id,
      previousData: { status: previousStatus },
      newData: { status: newStatus, notes },
    });

    return updatedOrder;
  },

  /**
   * Assign a technician to an order (by PA/Admin)
   */
  async assignTechnician(
    orderId: string,
    technician: { id: string; name: string },
    assignedBy: { userId: string; name: string; role: UserRole }
  ): Promise<ServiceOrder | null> {
    const existing = await this.getOrderById(orderId);
    if (!existing) return null;

    const updatedData: Partial<ServiceOrder> = {
      assignedTechnicianId: technician.id,
      assignedTechnicianName: technician.name,
      status: existing.status === 'ORDER_RECEIVED' ? 'WAITING_INSPECTION' : existing.status,
      updatedAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.ORDERS, existing.id);
        await updateDoc(docRef, updatedData);
      } catch (err) {
        console.warn('Firebase assign tech error:', err);
      }
    }

    const updated = { ...existing, ...updatedData };
    localOrdersCache = localOrdersCache.map((o) => (o.id === existing.id ? updated : o));

    await auditService.log({
      outletId: existing.outletId,
      userId: assignedBy.userId,
      userName: assignedBy.name,
      userRole: assignedBy.role,
      action: 'ASSIGN_TECHNICIAN',
      targetCollection: COLLECTIONS.ORDERS,
      targetId: existing.id,
      newData: { technicianId: technician.id, technicianName: technician.name },
    });

    return updated;
  },

  /**
   * Submit technician inspection notes.
   * If there is an additional cost discovered, status moves to CUSTOMER_APPROVAL.
   */
  async submitInspection(
    orderId: string,
    params: {
      notes: string;
      additionalCost?: number;
      photosBefore?: string[];
    },
    user: { userId: string; name: string; role: UserRole }
  ): Promise<ServiceOrder | null> {
    const existing = await this.getOrderById(orderId);
    if (!existing) return null;

    const hasAdditionalCost = (params.additionalCost || 0) > 0;
    const finalCost = existing.estimatedCost + (params.additionalCost || 0);

    const updatedData: Partial<ServiceOrder> = {
      inspectionNotes: params.notes,
      additionalCost: params.additionalCost || 0,
      finalCost,
      status: hasAdditionalCost ? 'CUSTOMER_APPROVAL' : 'IN_PROGRESS',
      customerApprovalStatus: hasAdditionalCost ? 'PENDING' : 'APPROVED',
      photosBefore: params.photosBefore || existing.photosBefore,
      updatedAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.ORDERS, existing.id);
        await updateDoc(docRef, updatedData);
      } catch (err) {
        console.warn('Firebase inspection submit error:', err);
      }
    }

    const updated = { ...existing, ...updatedData };
    localOrdersCache = localOrdersCache.map((o) => (o.id === existing.id ? updated : o));

    await auditService.log({
      outletId: existing.outletId,
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'SUBMIT_INSPECTION',
      targetCollection: COLLECTIONS.ORDERS,
      targetId: existing.id,
      newData: updatedData as Record<string, unknown>,
    });

    return updated;
  },

  /**
   * Customer approval for additional service cost
   */
  async customerApproval(orderId: string, approved: boolean): Promise<ServiceOrder | null> {
    const existing = await this.getOrderById(orderId);
    if (!existing) return null;

    const newStatus: ServiceStatus = approved ? 'IN_PROGRESS' : 'CANCELLED';

    const updatedData: Partial<ServiceOrder> = {
      customerApprovalStatus: approved ? 'APPROVED' : 'REJECTED',
      status: newStatus,
      updatedAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.ORDERS, existing.id);
        await updateDoc(docRef, updatedData);
      } catch (err) {
        console.warn('Firebase approval update error:', err);
      }
    }

    const updated = { ...existing, ...updatedData };
    localOrdersCache = localOrdersCache.map((o) => (o.id === existing.id ? updated : o));

    return updated;
  },
};
