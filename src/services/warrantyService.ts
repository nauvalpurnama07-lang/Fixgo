import { db, COLLECTIONS, isFirebaseConfigured } from '@/lib/firebase';
import { collection, doc, setDoc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { DigitalWarranty, ServiceOrder } from '@/types';
import { auditService } from './auditService';

let localWarranties: Record<string, DigitalWarranty> = {
  'WRN-TASIK-2611-0941': {
    warrantyCode: 'WRN-TASIK-2611-0941',
    orderId: 'FXG-TASIK-2611-0849',
    outletId: 'outlet_tasikmalaya',
    customerName: 'Ahmad Fauzi',
    customerPhone: '081234567890',
    deviceModel: 'iPhone 13 Pro (128GB)',
    serviceType: 'Ganti Baterai Original High Capacity',
    component: 'Baterai Original High Capacity',
    durationMonths: 18,
    startDate: '14 November 2026',
    validUntil: '14 Mei 2028',
    isActive: true,
    status: 'ACTIVE',
    termsAndConditions: [
      'Garansi mencakup penurunan battery health drastis atau sel baterai kembung.',
      'Segel lab FixGo pada komponen harus utuh dan tidak terindikasi bongkar mandiri.',
      'Garansi tidak berlaku jika unit terkena cairan (water damage) atau benturan keras fisik pasca servis.',
      'Klaim garansi instan di outlet Tasikmalaya cukup sebutkan Nomor Order atau tunjukkan QR Code ini.',
    ],
    createdAt: '2026-11-14T10:00:00Z',
  },
  'WRN-TASIK-1205-0321': {
    warrantyCode: 'WRN-TASIK-1205-0321',
    orderId: 'FXG-TASIK-1205-7712',
    outletId: 'outlet_tasikmalaya',
    customerName: 'Siti Rahmawati',
    customerPhone: '085711223344',
    deviceModel: 'iPhone 12 (64GB)',
    serviceType: 'Ganti Layar Retina OLED + TrueTone',
    component: 'Layar Retina OLED + TrueTone IC',
    durationMonths: 12,
    startDate: '10 Mei 2026',
    validUntil: '10 Mei 2027',
    isActive: true,
    status: 'ACTIVE',
    termsAndConditions: [
      'Garansi mencakup malfungsi layar sentuh (ghost touch) dan garis vertikal non-benturan.',
      'Pecah kaca luar, retak dalam, atau kemasukan air membatalkan garansi otomatis.',
      'Simpan bukti digital ini untuk percepatan klaim di outlet FixGo Tasikmalaya.',
    ],
    createdAt: '2026-05-10T11:00:00Z',
  },
};

export const warrantyService = {
  /**
   * Generates a unique warranty code: WRN-TASIK-YYYY-XXXX
   */
  generateWarrantyCode(outletPrefix = 'TASIK'): string {
    const year = new Date().getFullYear();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `WRN-${outletPrefix}-${year}-${randomSuffix}`;
  },

  /**
   * Automatically issue digital warranty once a repair is marked COMPLETED
   */
  async issueWarranty(order: ServiceOrder): Promise<DigitalWarranty> {
    const warrantyCode = this.generateWarrantyCode();
    const startDate = new Date();
    const durationMonths = order.warrantyTierMonths || 12;

    const expiryDate = new Date(startDate);
    expiryDate.setMonth(expiryDate.getMonth() + durationMonths);

    const formatDateIndo = (d: Date) =>
      d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

    const partsName =
      order.partsUsed && order.partsUsed.length > 0
        ? order.partsUsed.map((p) => p.name).join(', ')
        : order.selectedService;

    const newWarranty: DigitalWarranty = {
      warrantyCode,
      orderId: order.id,
      outletId: order.outletId || 'outlet_tasikmalaya',
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      deviceModel: order.deviceModel,
      serviceType: order.selectedService,
      component: partsName,
      durationMonths,
      startDate: formatDateIndo(startDate),
      validUntil: formatDateIndo(expiryDate),
      isActive: true,
      status: 'ACTIVE',
      termsAndConditions: [
        'Garansi resmi berlaku untuk suku cadang dan jasa pemasangan yang tercantum.',
        'Segel garansi internal FixGo harus tetap utuh dan belum pernah dibongkar pihak ketiga.',
        'Kerusakan akibat kelalaian pengguna (terbentur, pecah, terlindas, atau kemasukan air) menggugurkan garansi.',
        'Klaim garansi dapat diproses langsung di outlet FixGo Tasikmalaya dengan memindai QR Code ini.',
      ],
      createdAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured) {
      try {
        const docRef = doc(db, COLLECTIONS.WARRANTIES, warrantyCode);
        await setDoc(docRef, newWarranty);
      } catch (err) {
        console.warn('Firebase warranty issuance failed:', err);
      }
    }

    localWarranties[warrantyCode] = newWarranty;

    await auditService.log({
      outletId: order.outletId,
      userId: order.assignedTechnicianId || 'SYSTEM',
      userName: order.assignedTechnicianName || 'Sistem Garansi Otomatis',
      userRole: 'technician',
      action: 'ISSUE_WARRANTY',
      targetCollection: COLLECTIONS.WARRANTIES,
      targetId: warrantyCode,
      newData: { orderId: order.id, customerName: order.customerName, validUntil: newWarranty.validUntil },
    });

    return newWarranty;
  },

  /**
   * Look up warranty by warrantyCode or orderId
   */
  async findWarranty(queryStr: string): Promise<DigitalWarranty | null> {
    const q = queryStr.trim().toUpperCase();

    if (isFirebaseConfigured) {
      try {
        // Try direct warrantyCode
        const docRef = doc(db, COLLECTIONS.WARRANTIES, q);
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          return snap.data() as DigitalWarranty;
        }

        // Try orderId lookup
        const orderQ = query(collection(db, COLLECTIONS.WARRANTIES), where('orderId', '==', q));
        const orderSnap = await getDocs(orderQ);
        if (!orderSnap.empty) {
          return orderSnap.docs[0].data() as DigitalWarranty;
        }
      } catch (err) {
        console.warn('Firestore fetch warranty error:', err);
      }
    }

    // Check local store
    if (localWarranties[q]) return localWarranties[q];

    const matchByOrder = Object.values(localWarranties).find(
      (w) => w.orderId.toUpperCase() === q || w.orderId.toUpperCase().includes(q)
    );
    if (matchByOrder) return matchByOrder;

    return null;
  },
};
