// Verified WLY01 snapshots bundled with the server (ADR-03, G-01). next.config traces content/timetables into the
// push routes. Files are named <year>.v<n>.json; only snapshots with source.verifiedAt count.
import 'server-only';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TimetableSnapshot } from '@/lib/contracts/schedule';
import type { SnapshotFor } from './occurrences';

const DIR = join(process.cwd(), 'content/timetables/WLY01');

let snapshots: { n: number; s: TimetableSnapshot }[] | null = null;

function load() {
  snapshots ??= existsSync(DIR)
    ? readdirSync(DIR).flatMap((f) => {
        const m = /^\d{4}\.v(\d+)\.json$/.exec(f);
        if (!m) return [];
        const s = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as TimetableSnapshot;
        return s.source?.verifiedAt ? [{ n: Number(m[1]), s }] : [];
      })
    : [];
  return snapshots;
}

/** Highest verified version covering the date, or null (anchored and prep slots then suspend). */
export const snapshotFor: SnapshotFor = (d) =>
  load().filter(({ s }) => s.coveredFrom <= d && d <= s.coveredTo).sort((a, b) => b.n - a.n)[0]?.s ?? null;
