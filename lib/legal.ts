/**
 * Who runs SignalReach, for the Privacy Policy, Terms and Refund Policy.
 * Fill in `legalName` (a registered company, or your own name as a sole trader) and `country`
 * (whose law governs the Terms) before these pages go live; until then the pages show a
 * highlighted placeholder so nobody mistakes them for final.
 */
export const LEGAL = {
  product: 'SignalReach',
  legalName: 'Abdurrahman Sheriff',
  country: '',
  effective: '2 January 2027',
} as const;

export function contactEmail(): string | null {
  return process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;
}
