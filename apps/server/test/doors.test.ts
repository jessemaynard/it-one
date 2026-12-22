import { describe, expect, it } from 'vitest';
import { doorAdvice, parseEntrances } from '../src/doors/index.ts';

const row = (lat: string, lon: string, exit = 'YES') => ({ gtfs_stop_id: 'B', entrance_latitude: lat, entrance_longitude: lon, exit_allowed: exit, entrance_type: 'Stair' });
// a north-south platform centred on 40.7000, -73.9900; exits about 90 m either side
const entrances = parseEntrances([row('40.7008', '-73.9900'), row('40.6992', '-73.9900'), row('40.7030', '-73.9900', 'NO')]);
const base = { entrances, stationId: 'B', routeId: 'Q', previousId: 'A', station: [-73.99, 40.7] as [number, number], track: [[-73.99, 40.69], [-73.99, 40.7]] as [number, number][], changeTo: null };

describe('door advice', () => {
  it('picks the end of the train by the exit nearest the destination, in the direction of travel', () => {
    expect(doorAdvice({ ...base, target: [-73.99, 40.71] }).position).toBe('front');
    expect(doorAdvice({ ...base, target: [-73.99, 40.69] }).position).toBe('back');
    // the same exit is at the other end when travelling the other way
    expect(doorAdvice({ ...base, track: [[-73.99, 40.71], [-73.99, 40.7]], target: [-73.99, 40.71] }).position).toBe('back');
  });

  it('ignores entry-only points and gives no estimate without a basis', () => {
    expect(doorAdvice({ ...base, target: [-73.99, 40.71] }).exit?.lat).toBe(40.7008);
    expect(doorAdvice({ ...base, target: null, changeTo: 'F' })).toMatchObject({ position: null, exit: null, changeTo: 'F' });
    expect(doorAdvice({ ...base, stationId: 'Z', target: [-73.99, 40.71] }).position).toBeNull();
  });
});
