// Enterprise mode (ENTERPRISE_MODE=1): team keys, daily quota, PII masking, citation guard, audit log.
// Pure functions where possible, so they can be tested without a server.

export type Team = { team: string; dailyRequests: number };

const HALF: Record<string, string> = { "－": "-", "‐": "-", "‑": "-", "–": "-", "—": "-", "―": "-", "−": "-", "＠": "@", "．": ".", "＋": "+" };

// 1:1 character mapping, so match positions stay valid in the original text.
function normalize(text: string): string {
  return text.replace(/[０-９－‐‑–—―−＠．＋]/g, (c) => HALF[c] ?? String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

const RULES: [string, RegExp][] = [
  ["EMAIL", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g],
  ["PHONE", /(?<![\dA-Za-z-])(?:\+81[ -]?\d{1,4}[ -]?\d{1,4}[ -]?\d{4}|0\d{1,4}-\d{1,4}-\d{4}|0[789]0\d{8}|0(?:120|800)-\d{3}-\d{3})(?![\d-])/g],
  ["POSTAL", /〒 ?\d{3}-?\d{4}(?!\d)|(?<![\dA-Za-z-])\d{3}-\d{4}(?![\d-])/g],
];

export function maskPII(text: string): { text: string; count: number } {
  const normalized = normalize(text);
  const spans: [number, number, string][] = [];
  for (const [label, pattern] of RULES) {
    for (const match of Array.from(normalized.matchAll(pattern))) {
      const start = match.index!;
      const end = start + match[0].length;
      if (!spans.some(([s, e]) => start < e && s < end)) spans.push([start, end, label]);
    }
  }
  let out = text;
  for (const [start, end, label] of spans.sort((a, b) => b[0] - a[0])) {
    out = `${out.slice(0, start)}[${label}]${out.slice(end)}`;
  }
  return { text: out, count: spans.length };
}

/** ENTERPRISE_KEYS='{"key":{"team":"care-a","dailyRequests":200}}'. Bad JSON means nobody gets in. */
export function findTeam(key: string | null, config: string | undefined): Team | null {
  if (!key || !config) return null;
  try {
    const keys = JSON.parse(config);
    return Object.prototype.hasOwnProperty.call(keys, key) ? (keys[key] as Team) : null;
  } catch {
    return null;
  }
}

// In memory: per server instance. A shared store is needed when several instances run.
const used = new Map<string, number>();

/** Counts one request; false when the team's quota for the day (JST) is spent. */
export function takeQuota(team: Team, now = Date.now()): boolean {
  const day = new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
  const id = `${team.team}:${day}`;
  const count = used.get(id) ?? 0;
  if (count >= team.dailyRequests) return false;
  used.set(id, count + 1);
  return true;
}

/** An answer is accepted only if it cites at least one excerpt and no excerpt that does not exist. */
export function citationsValid(answer: string, sourceCount: number): boolean {
  const cited = Array.from(normalize(answer).matchAll(/\[(\d+)\]/g), (m) => Number(m[1]));
  return cited.length > 0 && cited.every((n) => n >= 1 && n <= sourceCount);
}

export type AuditEntry = {
  team: string;
  status: number;
  outcome: "answered" | "not_found" | "uncited_rejected" | "quota" | "error";
  piiMasked: number;
  sources: number;
  latencyMs: number;
};

/** One JSON line per request. Never the question or the answer. */
export function audit(entry: AuditEntry): void {
  console.log(JSON.stringify({ type: "audit", at: new Date().toISOString(), ...entry }));
}
