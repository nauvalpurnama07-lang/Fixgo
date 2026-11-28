import { db, COLLECTIONS, isFirebaseConfigured } from '@/lib/firebase';
import { collection, doc, setDoc, getDocs, query, where, orderBy, limit } from 'firebase/firestore';
import { AuditLog, UserRole } from '@/types';

export const auditService = {
  /**
   * Records an audit log entry whenever a critical business event occurs.
   * Logs cannot be deleted by technicians or PA/Cashiers.
   */
  async log(data: {
    outletId: string;
    userId: string;
    userName: string;
    userRole: UserRole;
    action: string;
    targetCollection: string;
    targetId: string;
    previousData?: Record<string, unknown> | null;
    newData?: Record<string, unknown> | null;
  }): Promise<AuditLog> {
    const logId = `LOG-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const newLog: AuditLog = {
      id: logId,
      outletId: data.outletId,
      userId: data.userId,
      userName: data.userName,
      userRole: data.userRole,
      action: data.action,
      targetCollection: data.targetCollection,
      targetId: data.targetId,
      previousData: data.previousData || null,
      newData: data.newData || null,
      timestamp: new Date().toISOString(),
    };

    if (isFirebaseConfigured) {
      try {
        const logRef = doc(db, COLLECTIONS.AUDIT_LOGS, logId);
        await setDoc(logRef, newLog);
      } catch (err) {
        console.warn('Firebase AuditLog write warning:', err);
      }
    }

    return newLog;
  },

  /**
   * Retrieves recent audit logs for an outlet (Owner-only view).
   */
  async getLogs(outletId: string, maxResults = 50): Promise<AuditLog[]> {
    if (!isFirebaseConfigured) {
      return [
        {
          id: 'LOG-DEMO-01',
          outletId,
          userId: 'PA-ADMIN-01',
          userName: 'Admin Outlet',
          userRole: 'pa',
          action: 'CREATE_ORDER',
          targetCollection: 'orders',
          targetId: 'FXG-TASIK-2026-0849',
          timestamp: new Date(Date.now() - 3600000).toISOString(),
        },
        {
          id: 'LOG-DEMO-02',
          outletId,
          userId: 'TECH-TASIK-02',
          userName: 'Rian (Teknisi Lab)',
          userRole: 'technician',
          action: 'DEDUCT_STOCK',
          targetCollection: 'inventory',
          targetId: 'BAT-IP13P-ORIG',
          timestamp: new Date(Date.now() - 1800000).toISOString(),
        },
      ];
    }

    try {
      const q = query(
        collection(db, COLLECTIONS.AUDIT_LOGS),
        where('outletId', '==', outletId),
        orderBy('timestamp', 'desc'),
        limit(maxResults)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as AuditLog);
    } catch (err) {
      console.warn('Failed to fetch audit logs from Firebase, falling back:', err);
      return [];
    }
  },
};
