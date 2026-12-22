/** Regressions for behaviour observed in the live NYCT feeds. */
import { describe, expect, it } from 'vitest';
import { decodeFeed } from '../src/ingest/decode.ts';
import { StaticContext } from '../src/engine/context.ts';
import { History } from '../src/ingest/history.ts';
import { parseEquipment } from '../src/ingest/notices.ts';
import { Store } from '../src/ingest/store.ts';
import { MTA_SUBWAY_FEEDS as feeds } from '../src/providers/mta-subway.ts';
import { DATE, encodeFeed, miniStatic, T0 } from './mini.ts';

const s = miniStatic();
const store = () => new Store(s.ctx, feeds, new History(':memory:', 1), 'test', () => T0);
const id = '036000_1..N01R';

describe('live feed patterns', () => {
  it('discards placeholder vehicles carrying a future movement time', () => {
    const [t] = decodeFeed(encodeFeed(T0, [{ id, assigned: false, stops: [['101', T0 + 600]], vehicle: { station: '101', timestamp: T0 + 600 } }])).trips;
    expect(t.vehicle).toBeNull();
  });
  it('does not draw a train "in transit" to its own origin before departure', () => {
    const st = store();
    st.apply(feeds[0], encodeFeed(T0, [{ id: '036600_1..N01R', stops: [['101', T0 + 300], ['102', T0 + 420]], vehicle: { station: '101' } }]));
    expect(st.trains()).toEqual([]);
  });
  it('ignores predictions for timing points that are not stations', () => {
    const st = store();
    st.apply(feeds[0], encodeFeed(T0, [{ id, stops: [['B99', T0 + 20], ['103', T0 + 90]], vehicle: { station: 'B99' } }]));
    expect(st.trains()[0]).toMatchObject({ nextStationId: '103', status: null });
  });
  it('treats "stopped at" a station already dropped from predictions as having left it', () => {
    const st = store();
    st.apply(feeds[0], encodeFeed(T0, [{ id, stops: [['103', T0 + 60], ['104', T0 + 180]], vehicle: { station: '102', status: 1 } }]));
    const [t] = st.trains();
    expect(t).toMatchObject({ lastStationId: '102', nextStationId: '103', status: null, path: ['102>103', '103>104'] });
    expect(t.basis).toContain('superseded');
  });
  it('matches ids that differ only in the number of dots', () => {
    expect(new StaticContext(s.g, s.network).matchTrip('036000_1.N01R', DATE)?.id).toBe('M_036000_1..N01R');
  });
  it('matches outage station names despite spacing and punctuation', () => {
    const network = { ...s.network, stations: [{ ...s.network.stations[0], id: 'A41', name: 'Jay St-MetroTech', routes: ['A'] }] };
    expect(parseEquipment([{ equipment: 'E1', station: 'Jay St-Metro Tech', trainno: 'A/C' }], network)[0].stationIds).toEqual(['A41']);
  });
});
