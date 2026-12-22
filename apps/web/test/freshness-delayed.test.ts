import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@ntl/shared';
import { health } from '../src/lib/freshness.ts';

const snap = (feedTimestamp: number) => ({ generatedAt: feedTimestamp, source: 'live', trains: [], feeds: [{ id: 'l', label: 'L', routes: ['L'], kind: 'trips', state: 'ok', feedTimestamp }] }) as unknown as Snapshot;

describe('data lag notice (MTA terms)', () => {
  it('warns after one minute and marks stale after ninety seconds', () => {
    expect(health(snap(1000), 'open', 1059).label).toBe('Live');
    expect(health(snap(1000), 'open', 1061).banner).toContain('may not be real time');
    expect(health(snap(1000), 'open', 1091).level).toBe('stale');
  });
});
