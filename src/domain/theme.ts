import { SchoolConfig } from './types.js';

const SAFE_HEX = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHexColor(value: string, fallback: string): string {
  return SAFE_HEX.test(value.trim()) ? value.trim() : fallback;
}

export function applySchoolTheme(school: Pick<SchoolConfig, 'primaryColor' | 'accentColor'>): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--clasra-primary', sanitizeHexColor(school.primaryColor, '#141517'));
  root.style.setProperty('--clasra-accent', sanitizeHexColor(school.accentColor, '#4c8bf5'));
}
