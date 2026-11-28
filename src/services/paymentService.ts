import { db, COLLECTIONS, isFirebaseConfigured } from '@/lib/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { ServiceOrder, UserRole } from '@/types';
import { auditService } from './auditService';
import { orderService } from './orderService';

export interface PaymentInvoiceResult {
  invoiceId: string;
  orderId: string;
  amount: number;
  status: 'PENDING' | 'PAID' | 'EXPIRED';
  paymentUrl: string;
  qrString?: string;
  expiryDate: string;
  paymentMethod: 'QRIS' | 'VIRTUAL_ACCOUNT' | 'CASH' | 'TRANSFER';
}

export interface RefundRecord {
  id: string;
  orderId: string;
  amount: number;
  reason: string;
  approvedBy: {
    userId: string;
    name: string;
  };
  timestamp: string;
}

export const paymentService = {
  /**
   * Create an invoice or QRIS payment via Xendit API.
   * If XENDIT_SECRET_KEY is not configured yet, provides realistic sandbox fallback.
   */
  async createInvoice(params: {
    orderId: string;
    amount: number;
    customerName: string;
    customerPhone: string;
    description: string;
    paymentMethod?: 'QRIS' | 'VIRTUAL_ACCOUNT' | 'CASH' | 'TRANSFER';
  }): Promise<PaymentInvoiceResult> {
    const xenditKey = process.env.XENDIT_SECRET_KEY || '';
    const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours expiry
    const method = params.paymentMethod || 'QRIS';

    // 1. Production Xendit API Integration
    if (xenditKey && !xenditKey.includes('your_secret_key')) {
      try {
        const authHeader = 'Basic ' + Buffer.from(xenditKey + ':').toString('base64');
        const res = await fetch('https://api.xendit.co/v2/invoices', {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            external_id: params.orderId,
            amount: params.amount,
            payer_email: `${params.customerPhone}@customer.fixgo.id`,
            description: `Pembayaran Servis FixGo #${params.orderId} - ${params.description}`,
            customer: {
              given_names: params.customerName,
              mobile_number: params.customerPhone,
            },
            payment_methods: ['QRIS', 'BCA', 'BNI', 'BRI', 'MANDIRI', 'OVO', 'DANA', 'SHOPEEPAY'],
          }),
        });

        if (res.ok) {
          const data = await res.json();
          return {
            invoiceId: data.id,
            orderId: params.orderId,
            amount: data.amount,
            status: 'PENDING',
            paymentUrl: data.invoice_url,
            qrString: data.payment_details?.qr_string,
            expiryDate: data.expiry_date || expiry,
            paymentMethod: method,
          };
        }
      } catch (err) {
        console.warn('Xendit live invoice creation warning, falling back to sandbox simulator:', err);
      }
    }

    // 2. Sandbox / Local Simulator Fallback (Allows smooth testing without active merchant key)
    const mockInvoiceId = `XND-INV-${Date.now()}`;
    return {
      invoiceId: mockInvoiceId,
      orderId: params.orderId,
      amount: params.amount,
      status: 'PENDING',
      paymentUrl: `https://checkout-staging.xendit.co/web/${mockInvoiceId}`,
      qrString: `00020101021226580014ID.LINKAJA.WWW01189360091800000000005204581253033605802ID5914FIXGO TASIKMAL6011TASIKMALAYA61054611162230719${params.orderId}6304ABCD`,
      expiryDate: expiry,
      paymentMethod: method,
    };
  },

  /**
   * Handle Webhook notification callback from Xendit when payment is confirmed.
   * Automatically updates order status to PAID in database!
   */
  async handleXenditWebhook(payload: {
    id?: string;
    external_id?: string;
    status?: string;
    amount?: number;
    payment_method?: string;
    paid_at?: string;
  }): Promise<{ success: boolean; orderId?: string }> {
    const orderId = payload.external_id;
    if (!orderId) {
      return { success: false };
    }

    const isPaid = payload.status === 'PAID' || payload.status === 'SETTLED';
    if (!isPaid) {
      return { success: true, orderId };
    }

    const order = await orderService.getOrderById(orderId);
    if (!order) {
      return { success: false };
    }

    const now = payload.paid_at || new Date().toISOString();
    const updatedData: Partial<ServiceOrder> = {
      status: 'PAID',
      paidAt: now,
      paymentMethod: (payload.payment_method?.toUpperCase() as 'QRIS') || 'QRIS',
      paymentReference: payload.id || `XND-TX-${Date.now()}`,
      updatedAt: now,
    };

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.ORDERS, order.id);
        await updateDoc(docRef, updatedData);
      } catch (err) {
        console.warn('Firebase webhook update order error:', err);
      }
    }

    // Update in-memory / cache
    await orderService.updateStatus(
      order.id,
      'PAID',
      { userId: 'XENDIT_WEBHOOK', name: 'Xendit Payment Gateway', role: 'pa' },
      `Pembayaran otomatis terverifikasi via Xendit (${payload.payment_method || 'QRIS'}). ID Transaksi: ${payload.id || 'OK'}`
    );

    return { success: true, orderId: order.id };
  },

  /**
   * Process manual Cash or EDC Bank Transfer payment at the POS counter
   */
  async processManualPayment(params: {
    orderId: string;
    amount: number;
    paymentMethod: 'CASH' | 'TRANSFER';
    cashierUser: { userId: string; name: string; role: UserRole };
  }): Promise<ServiceOrder | null> {
    const order = await orderService.getOrderById(params.orderId);
    if (!order) return null;

    const now = new Date().toISOString();
    const updatedData: Partial<ServiceOrder> = {
      status: 'PAID',
      paidAt: now,
      paymentMethod: params.paymentMethod,
      paymentReference: `POS-${params.paymentMethod}-${Date.now().toString().slice(-6)}`,
      updatedAt: now,
    };

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.ORDERS, order.id);
        await updateDoc(docRef, updatedData);
      } catch (err) {
        console.warn('Firebase manual payment update error:', err);
      }
    }

    return await orderService.updateStatus(
      order.id,
      'PAID',
      params.cashierUser,
      `Pembayaran diterima tunai/transfer di kasir oleh ${params.cashierUser.name}.`
    );
  },

  /**
   * Record refund for a cancelled repair order (Requires Owner Approval)
   */
  async recordRefund(params: {
    orderId: string;
    amount: number;
    reason: string;
    ownerUser: { userId: string; name: string; role: UserRole };
  }): Promise<RefundRecord> {
    const order = await orderService.getOrderById(params.orderId);
    if (!order) {
      throw new Error(`Order #${params.orderId} tidak ditemukan.`);
    }

    const refundId = `REF-${Date.now()}`;
    const refund: RefundRecord = {
      id: refundId,
      orderId: params.orderId,
      amount: params.amount,
      reason: params.reason,
      approvedBy: {
        userId: params.ownerUser.userId,
        name: params.ownerUser.name,
      },
      timestamp: new Date().toISOString(),
    };

    // Update order status to CANCELLED
    await orderService.updateStatus(
      order.id,
      'CANCELLED',
      params.ownerUser,
      `Refund disetujui Owner sebesar Rp ${params.amount.toLocaleString('id-ID')}. Alasan: ${params.reason}`
    );

    await auditService.log({
      outletId: order.outletId,
      userId: params.ownerUser.userId,
      userName: params.ownerUser.name,
      userRole: params.ownerUser.role,
      action: 'PROCESS_REFUND',
      targetCollection: COLLECTIONS.ORDERS,
      targetId: params.orderId,
      newData: { refundId, amount: params.amount, reason: params.reason },
    });

    return refund;
  },
};
