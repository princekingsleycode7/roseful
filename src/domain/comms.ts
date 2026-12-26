import { toLagosDateString } from './access.js';
import { Guardian, Invoice, NotificationChannel, NotificationOutboxItem } from './types.js';

export const FEE_REMINDER_OFFSETS_DAYS = [-7, 0, 3, 14] as const;

export function buildDedupeKey(eventType: string, targetId: string, scheduleTag: string): string {
  return `${eventType}:${targetId}:${scheduleTag}`;
}

export function isDaytimeInLagos(nowIso: string): boolean {
  const d = new Date(nowIso);
  const lagosHour = (d.getUTCHours() + 1) % 24;
  return lagosHour >= 8 && lagosHour < 19;
}

export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => vars[key] ?? '');
}

export function shouldSendFeeReminder(params: {
  invoice: Invoice;
  guardian: Guardian;
  channel: NotificationChannel;
  dedupeKey: string;
  existingOutbox: NotificationOutboxItem[];
  nowIso: string;
  requireDaytime?: boolean;
}): { send: boolean; reason?: string } {
  const { invoice, guardian, channel, dedupeKey, existingOutbox, nowIso, requireDaytime = true } = params;

  if (invoice.balanceKobo <= 0 || invoice.status === 'paid' || invoice.status === 'void') {
    return { send: false, reason: 'Invoice already paid or void — balance recheck blocked reminder.' };
  }
  if (!guardian.channelConsent[channel]) {
    return { send: false, reason: `Guardian has not consented to ${channel} messages.` };
  }
  if (existingOutbox.some((item) => item.dedupeKey === dedupeKey)) {
    return { send: false, reason: 'Duplicate message blocked by unique dedupe key.' };
  }
  if (requireDaytime && !isDaytimeInLagos(nowIso)) {
    return { send: false, reason: 'Outside Africa/Lagos daytime hours (08:00–19:00).' };
  }
  return { send: true };
}

export function computeReminderScheduleTag(dueDateIso: string, nowIso: string): string | null {
  const due = new Date(`${dueDateIso}T00:00:00Z`).getTime();
  const today = new Date(`${toLagosDateString(nowIso)}T00:00:00Z`).getTime();
  const diffDays = Math.round((today - due) / (24 * 60 * 60 * 1000));
  if ((FEE_REMINDER_OFFSETS_DAYS as readonly number[]).includes(diffDays)) {
    return diffDays >= 0 ? `due+${diffDays}` : `due${diffDays}`;
  }
  return null;
}
