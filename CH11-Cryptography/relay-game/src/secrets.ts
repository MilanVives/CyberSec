// Synthetic contract clauses. No real companies or people.
export const SECRETS: string[] = [
  'Price: EUR 48 000, delivery 14 March',
  'Penalty: EUR 900 per day after 2 May',
  'Discount 12 percent if paid within 10 days',
  'Warehouse code is ORCHID-7, gate B',
  'Signing bonus EUR 3 500, start 1 September',
  'Supplier pays shipping above 40 pallets',
  'Contract ends 30 June, no renewal',
  'Meet at platform 6, 08:15, red umbrella',
  'Budget cap EUR 120 000 for phase two',
  'Exclusive rights in Belgium for 3 years',
  'Down payment 25 percent, rest on delivery',
  'Server room PIN changes to 4417 on Monday',
  'Launch moved to 21 October, tell nobody',
  'Insurance covers EUR 2 million per incident',
];

export function pickSecrets(n: number, rand: () => number): string[] {
  const pool = [...SECRETS];
  const out: string[] = [];
  for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  return out;
}
