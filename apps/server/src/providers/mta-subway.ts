/**
 * Feed registry for the NYC subway + SIR provider. Additional agencies (LIRR, Metro-North,
 * bus, PATH, ferry) add their own registry and adapter next to this file.
 */
import type { FeedStatus } from '@ntl/shared';

export interface FeedDef { id: string; label: string; path: string; kind: FeedStatus['kind']; routes: string[] }

export const MTA_SUBWAY_FEEDS: FeedDef[] = [
  { id: '123456-7-S', label: '1 2 3 4 5 6 7 S', path: 'nyct%2Fgtfs', kind: 'trips', routes: ['1', '2', '3', '4', '5', '6', '6X', '7', '7X', 'GS'] },
  { id: 'ace', label: 'A C E', path: 'nyct%2Fgtfs-ace', kind: 'trips', routes: ['A', 'C', 'E', 'H', 'FS'] },
  { id: 'bdfm', label: 'B D F M', path: 'nyct%2Fgtfs-bdfm', kind: 'trips', routes: ['B', 'D', 'F', 'FX', 'M'] },
  { id: 'g', label: 'G', path: 'nyct%2Fgtfs-g', kind: 'trips', routes: ['G'] },
  { id: 'jz', label: 'J Z', path: 'nyct%2Fgtfs-jz', kind: 'trips', routes: ['J', 'Z'] },
  { id: 'l', label: 'L', path: 'nyct%2Fgtfs-l', kind: 'trips', routes: ['L'] },
  { id: 'nqrw', label: 'N Q R W', path: 'nyct%2Fgtfs-nqrw', kind: 'trips', routes: ['N', 'Q', 'R', 'W'] },
  { id: 'si', label: 'Staten Island Railway', path: 'nyct%2Fgtfs-si', kind: 'trips', routes: ['SI'] },
  { id: 'alerts', label: 'Service alerts', path: 'camsys%2Fsubway-alerts.json', kind: 'alerts', routes: [] },
  { id: 'equipment', label: 'Elevators & escalators', path: 'nyct%2Fnyct_ene.json', kind: 'equipment', routes: [] },
];
