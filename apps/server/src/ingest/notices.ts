/** Service alerts (Mercury JSON) and elevator/escalator outages. */
import type { Alert, EquipmentOutage, Network } from '@ntl/shared';
import { parentId } from '../static/gtfs.ts';
import { normalizeRoute } from './decode.ts';

const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();

function english(t: any): string | null {
  const list: any[] = t?.translation ?? [];
  const hit = list.find((x) => x.language === 'en') ?? list.find((x) => !x.language?.includes('html')) ?? list[0];
  return hit?.text ? plain(hit.text) : null;
}

export function severityOf(type: string): Alert['severity'] {
  if (/planned work|station notice|boarding change|extra service|elevator|information/i.test(type) && !/suspend/i.test(type)) return 'info';
  if (/suspend|delay|no (scheduled |midday |weekend |overnight )?(service|trains)/i.test(type)) return 'major';
  if (/reroute|skip|change|slow|express|local|reduced|some/i.test(type)) return 'minor';
  return 'info';
}

export const isActive = (periods: Alert['activePeriods'], now: number) =>
  !periods.length || periods.some((p) => (p.start ?? 0) <= now && (p.end ?? Infinity) >= now);

export function parseAlerts(json: any, now: number): { timestamp: number; alerts: Alert[] } {
  if (!json || !Array.isArray(json.entity) || !json.header) throw new Error('unexpected alerts payload');
  const alerts: Alert[] = [];
  for (const e of json.entity) {
    const a = e.alert;
    if (!a) continue;
    const m = a['transit_realtime.mercury_alert'] ?? {};
    const header = english(a.header_text);
    if (!header) continue;
    const periods = (a.active_period ?? []).map((p: any) => ({ start: p.start ? Number(p.start) : null, end: p.end ? Number(p.end) : null }));
    const activeNow = isActive(periods, now);
    if (periods.length && periods.every((p: Alert['activePeriods'][0]) => p.end !== null && p.end < now)) continue;
    const type = m.alert_type ?? 'Service alert';
    const routeIds = new Set<string>(), stationIds = new Set<string>();
    for (const i of a.informed_entity ?? []) {
      if (i.route_id) routeIds.add(normalizeRoute(i.route_id));
      if (i.stop_id) stationIds.add(parentId(i.stop_id));
    }
    alerts.push({
      id: e.id, type, header, description: english(a.description_text),
      routeIds: [...routeIds], stationIds: [...stationIds], activePeriods: periods, activeNow,
      updatedAt: Number(m.updated_at) || null, severity: severityOf(type),
    });
  }
  const rank = { major: 0, minor: 1, info: 2 };
  alerts.sort((a, b) => Number(b.activeNow) - Number(a.activeNow) || rank[a.severity] - rank[b.severity] || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return { timestamp: Number(json.header.timestamp) || now, alerts };
}

// punctuation and spacing differ between datasets ("Jay St-Metro Tech" vs "Jay St-MetroTech")
const norm = (s: string) => s.toLowerCase()
  .replace(/\b(\d+)(?:st|nd|rd|th)\b(?=\s+(?:st|av|rd)\b)/g, '$1').replace(/\bstreet\b/g, 'st').replace(/\bavenue\b|\bave\b/g, 'av')
  .replace(/[^a-z0-9]+/g, '');

export function parseEquipment(json: any, network: Network): EquipmentOutage[] {
  if (!Array.isArray(json)) throw new Error('unexpected equipment payload');
  const byName = new Map<string, Network['stations']>();
  for (const s of network.stations) (byName.get(norm(s.name)) ?? byName.set(norm(s.name), []).get(norm(s.name))!).push(s);
  return json
    .filter((r: any) => r.equipment && r.station && r.isupcomingoutage !== 'Y')
    .map((r: any) => {
      const routes = String(r.trainno ?? '').split(/[\/,\s]+/).filter(Boolean);
      // published names are free text: require an exact normalised name and a shared route
      const hits = (byName.get(norm(r.station)) ?? []).filter((s) => !routes.length || s.routes.some((x) => routes.includes(x)));
      return {
        equipmentId: String(r.equipment),
        kind: r.equipmenttype === 'EL' ? 'elevator' as const : r.equipmenttype === 'ES' ? 'escalator' as const : 'other' as const,
        stationName: String(r.station), stationIds: hits.map((s) => s.id), routes,
        serving: r.serving || null, reason: r.reason || null,
        ada: r.ADA === 'Y' ? true : r.ADA === 'N' ? false : null,
        since: r.outagedate || null, estimatedReturn: r.estimatedreturntoservice || null,
      };
    });
}
