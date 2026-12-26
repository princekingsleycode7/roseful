import { ExtractedCell, NotificationChannel, PaymentRecord } from '../../src/domain/types';

/**
 * TEST-ONLY fake adapters. Never import these in src/ or server.ts production code.
 */

export class FakeExtractionAdapter {
  name = 'fake-extraction-test-adapter';
  async extract(rows: Array<{ rowNumber: number; studentNumber: string; subjectCode: string; cells: ExtractedCell[] }>) {
    return {
      provider: this.name,
      model: 'test-deterministic',
      rows,
    };
  }
}

export class FakeNotificationAdapter {
  name = 'fake-notification-test-adapter';
  sent: Array<{ channel: NotificationChannel; recipient: string; dedupeKey: string; body: string }> = [];

  async send(params: { channel: NotificationChannel; recipient: string; dedupeKey: string; body: string }) {
    this.sent.push(params);
    return { messageId: `fake-${this.sent.length}`, status: 'sent' as const };
  }
}

export class FakePaymentAdapter {
  name = 'fake-payment-test-adapter';
  verified: Map<string, PaymentRecord> = new Map();

  recordVerified(payment: PaymentRecord) {
    this.verified.set(payment.providerReference, payment);
  }

  async verify(reference: string) {
    return this.verified.get(reference) ?? null;
  }
}
