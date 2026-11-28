import { NextRequest, NextResponse } from 'next/server';
import { paymentService } from '@/services';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { orderId, amount, customerName, customerPhone, description, paymentMethod } = body;

    if (!orderId || !amount) {
      return NextResponse.json(
        { error: 'Parameter orderId dan amount wajib diisi.' },
        { status: 400 }
      );
    }

    const invoice = await paymentService.createInvoice({
      orderId,
      amount: Number(amount),
      customerName: customerName || 'Pelanggan FixGo',
      customerPhone: customerPhone || '081234567890',
      description: description || 'Pembayaran Jasa Servis iPhone',
      paymentMethod: paymentMethod || 'QRIS',
    });

    return NextResponse.json({ success: true, invoice });
  } catch (error) {
    console.error('Xendit create invoice API error:', error);
    return NextResponse.json(
      { error: 'Gagal membuat tagihan pembayaran Xendit.' },
      { status: 500 }
    );
  }
}
