/**
 * Integer kobo money helpers — zero floating-point arithmetic anywhere in Clasra.
 */

export function assertIntegerKobo(amount: number, label = 'amountKobo'): number {
  if (!Number.isFinite(amount) || !Number.isInteger(amount)) {
    throw new Error(`${label} must be an integer value in kobo, got ${amount}`);
  }
  return amount;
}

export function nairaToKobo(nairaInput: string | number): number {
  if (typeof nairaInput === 'number') {
    if (!Number.isFinite(nairaInput)) throw new Error('Invalid Naira amount');
    return Math.round(nairaInput * 100);
  }
  const cleaned = nairaInput.replace(/[₦,\s]/g, '').trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Invalid Naira string: "${nairaInput}"`);
  }
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [whole, frac = ''] = unsigned.split('.');
  const padded = (frac + '00').slice(0, 2);
  const kobo = parseInt(whole, 10) * 100 + parseInt(padded, 10);
  return negative ? -kobo : kobo;
}

export function addKobo(...amounts: number[]): number {
  return amounts.reduce((sum, a) => sum + assertIntegerKobo(a), 0);
}

export function subtractKobo(a: number, b: number): number {
  return assertIntegerKobo(a) - assertIntegerKobo(b);
}

export function formatNaira(kobo: number, options?: { showKobo?: boolean }): string {
  assertIntegerKobo(kobo);
  const negative = kobo < 0;
  const abs = Math.abs(kobo);
  const naira = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedWhole = naira.toLocaleString('en-NG');
  const showKobo = options?.showKobo ?? rem > 0;
  const body = showKobo ? `${formattedWhole}.${String(rem).padStart(2, '0')}` : formattedWhole;
  return `${negative ? '-' : ''}₦${body}`;
}

export function formatNairaCompact(kobo: number): string {
  const naira = assertIntegerKobo(kobo) / 100;
  const abs = Math.abs(naira);
  const sign = naira < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}₦${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}₦${(abs / 1_000).toFixed(1)}k`;
  return formatNaira(kobo, { showKobo: false });
}
