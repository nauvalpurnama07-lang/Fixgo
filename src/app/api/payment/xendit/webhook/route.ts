import { NextRequest, NextResponse } from 'next/server';
import { paymentService } from '@/services';

export async function POST(req: NextRequest) {
  try {
    const callbackToken = req.headers.get('x-callback-token');
    const configuredToken = process.env.XENDIT_WEBHOOK_VERIFICATION_TOKEN;

    // Verify token if configured in production
    if (configuredToken && callbackToken && callbackToken !== configuredToken) {
      console.warn('Xendit webhook signature verification mismatch!');
      return NextResponse.json({ error: 'Unauthorized webhook token' }, { status: 401 });
    }

    const payload = await req.json();

    // Process notification & update order status to PAID
    const result = await paymentService.handleXenditWebhook(payload);

    return NextResponse.json({
      received: true,
      success: result.success,
      orderId: result.orderId,
    });
  } catch (error) {
    console.error('Xendit webhook handler error:', error);
    return NextResponse.json(
      { error: 'Internal webhook processing error' },
      { status: 500 }
    );
  }
}
