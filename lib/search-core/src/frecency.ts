// "Frecency": how often and how recently a link was opened. Modelled on Firefox's address bar,
// where recent visits count for more than old ones.
const DAY = 86_400_000;

export interface FrecencyInput {
  visitCount: number;
  lastVisitedAt?: Date | string | number | null;
  createdAt: Date | string | number;
  pinned?: boolean | null;
}

function ms(v: Date | string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  return v instanceof Date ? v.getTime() : typeof v === "number" ? v : new Date(v).getTime();
}

/** 1 for the last few days, falling to 0.35 for anything older than three months. */
export function recencyFactor(ageDays: number): number {
  if (ageDays <= 4) return 1;
  if (ageDays <= 14) return 0.85;
  if (ageDays <= 31) return 0.7;
  if (ageDays <= 90) return 0.5;
  return 0.35;
}

/** Added to a text score. Visit counts grow slowly (log), fade with age, and new saves get a small lift. */
export function frecency(d: FrecencyInput, now: number = Date.now()): number {
  const created = ms(d.createdAt);
  const lastVisit = ms(d.lastVisitedAt);
  const visited = d.visitCount > 0 && lastVisit > 0 ? recencyFactor((now - lastVisit) / DAY) : 0.35;
  const fresh = Math.max(0, 0.3 - (now - (lastVisit || created)) / DAY / 365);
  return Math.log1p(d.visitCount) * 0.35 * visited + (d.pinned ? 0.4 : 0) + fresh;
}
