export type UserRole = 'owner' | 'pa' | 'technician' | 'customer';

export type ServiceStatus =
  | 'ORDER_RECEIVED'
  | 'WAITING_INSPECTION'
  | 'CUSTOMER_APPROVAL'
  | 'WAITING_PAYMENT'
  | 'PAID'
  | 'IN_PROGRESS'
  | 'QUALITY_CONTROL'
  | 'COMPLETED'
  | 'PICKED_UP'
  | 'CANCELLED';

export interface PartUsage {
  partId: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface ServiceOrder {
  id: string; // e.g. "FXG-TASIK-2026-0849"
  outletId: string; // e.g. "outlet_tasikmalaya"
  customerName: string;
  customerPhone: string;
  deviceModel: string;
  issueDescription: string;
  selectedService: string;
  warrantyTierMonths: number; // 6, 12, or 18
  status: ServiceStatus;
  estimatedCost: number;
  additionalCost?: number;
  finalCost?: number;
  assignedTechnicianId?: string;
  assignedTechnicianName?: string;
  inspectionNotes?: string;
  customerApprovalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  photosBefore?: string[];
  photosAfter?: string[];
  partsUsed?: PartUsage[];
  warrantyCode?: string;
  paymentMethod?: 'QRIS' | 'CASH' | 'TRANSFER';
  paymentReference?: string;
  paidAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItem {
  id: string;
  sku: string; // unique code, e.g. "BAT-IP13P-ORIG"
  name: string;
  category: 'screen' | 'battery' | 'housing' | 'camera' | 'ic_chip' | 'tool' | 'accessory';
  compatibleDevices: string[];
  purchasePrice: number; // HPP (Harga Pokok Pembelian)
  sellingPrice: number; // Retail price
  stockQty: number;
  minStockAlert: number;
  supplierName?: string;
  outletId: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  outletId: string;
  sku: string;
  partName: string;
  type: 'IN' | 'OUT' | 'ADJUSTMENT_OPNAME';
  quantity: number;
  previousStock: number;
  currentStock: number;
  orderId?: string;
  supplierName?: string;
  reason: string;
  performedBy: {
    userId: string;
    name: string;
    role: UserRole;
  };
  createdAt: string;
}

export interface StockOpnameItem {
  sku: string;
  name: string;
  systemQty: number;
  physicalQty: number;
  difference: number; // physicalQty - systemQty
  reason?: string;
}

export interface StockOpname {
  id: string;
  outletId: string;
  conductedBy: {
    userId: string;
    name: string;
    role: UserRole;
  };
  date: string;
  items: StockOpnameItem[];
  totalDiscrepancy: number;
  status: 'SUBMITTED' | 'APPROVED_BY_OWNER' | 'REJECTED';
  approvedBy?: {
    userId: string;
    name: string;
    timestamp: string;
  };
  notes?: string;
  createdAt: string;
}

export interface DigitalWarranty {
  warrantyCode: string; // e.g. "WRN-TASIK-2026-0941"
  orderId: string;
  outletId: string;
  customerName: string;
  customerPhone: string;
  deviceModel: string;
  serviceType: string;
  component: string;
  durationMonths: number;
  startDate: string;
  validUntil: string;
  isActive: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'CLAIMED' | 'VOID';
  termsAndConditions: string[];
  createdAt: string;
}

export interface StaffUser {
  id: string;
  staffId: string; // e.g. "TECH-TASIK-02"
  name: string;
  role: UserRole;
  outletId: string;
  phone?: string;
  email?: string;
  active: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  outletId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  targetCollection: string;
  targetId: string;
  previousData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  timestamp: string;
}
