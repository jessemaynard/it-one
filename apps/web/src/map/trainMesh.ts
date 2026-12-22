/**
 * New York subway cars modelled on the look of the current stainless-steel fleet: fluted sides, tall
 * door windows, a dark sign band across the ends and round route signs. Two sizes follow the real
 * split: numbered lines run shorter cars with three door pairs a side, lettered lines longer cars with
 * four. Which car class runs a trip is not in the feeds, so nothing more specific is drawn.
 * Lengths are relative to a lettered-line car (1), along +y (forward), z up.
 *
 * `body` carries its own vertex colours; `signs` is white and takes the line colour.
 */
type V = [number, number, number];
type RGB = [number, number, number];

const STEEL: RGB = [0.83, 0.85, 0.88];
const FLUTE: RGB = [0.62, 0.65, 0.7];
const ROOF: RGB = [0.56, 0.59, 0.64];
const DOOR: RGB = [0.73, 0.76, 0.8];
const SEAM: RGB = [0.3, 0.33, 0.38];
const GLASS: RGB = [0.07, 0.09, 0.14];
const BLACK: RGB = [0.05, 0.05, 0.07];
const UNDER: RGB = [0.14, 0.15, 0.17];
const HEAD: RGB = [1, 0.97, 0.82];
const TAIL: RGB = [0.9, 0.12, 0.1];
const SIGN: RGB = [1, 0.62, 0.15];
const WHITE: RGB = [1, 1, 1];

const W = 0.15; // half width
const FLOOR = 0.058;
const EAVE = 0.232;
const TOP = 0.278;

function builder(half: number) {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  /** A flat convex polygon, counter-clockwise seen from outside. */
  const face = (points: V[], color: RGB) => {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    for (let i = 1; i < points.length - 1; i++) {
      for (const p of [a, points[i], points[i + 1]]) {
        positions.push(...p);
        normals.push(n[0] / len, n[1] / len, n[2] / len);
        colors.push(...color);
      }
    }
  };
  /** A rectangle on one side of the car (side = 1 right, -1 left), lifted `out` from the wall. */
  const side = (s: 1 | -1, y0: number, y1: number, z0: number, z1: number, color: RGB, out: number) => {
    const x = s * (W + out);
    const [a, b] = s === 1 ? [y0, y1] : [y1, y0];
    face([[x, a, z0], [x, b, z0], [x, b, z1], [x, a, z1]], color);
  };
  /** A rectangle on an end of the car (end = 1 front, -1 back). */
  const end = (e: 1 | -1, x0: number, x1: number, z0: number, z1: number, color: RGB, out: number) => {
    const y = e * (half + out);
    const [a, b] = e === 1 ? [x1, x0] : [x0, x1];
    face([[a, y, z0], [b, y, z0], [b, y, z1], [a, y, z1]], color);
  };
  /** A round sign on an end of the car. */
  const disc = (e: 1 | -1, x: number, z: number, r: number, color: RGB, out: number) => {
    const points: V[] = Array.from({ length: 16 }, (_, i) => {
      const t = (i / 16) * 2 * Math.PI * -e;
      return [x + r * Math.cos(t), e * (half + out), z + r * Math.sin(t)];
    });
    face(points, color);
  };
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: RGB) => {
    face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], color);
    face([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], color);
    face([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], color);
    face([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], color);
    face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], color);
  };
  const mesh = () => ({
    attributes: {
      POSITION: { size: 3, value: new Float32Array(positions) },
      NORMAL: { size: 3, value: new Float32Array(normals) },
      colors: { size: 3, value: new Float32Array(colors) },
      TEXCOORD_0: { size: 2, value: new Float32Array((positions.length / 3) * 2) },
    },
  });
  return { face, side, end, disc, box, mesh };
}

function body(half: number, doors: number) {
  const m = builder(half);
  // cross-section with a smoothly rounded roof, counter-clockwise seen from the back
  const roof: [number, number][] = [[W, EAVE], [W * 0.93, 0.254], [W * 0.76, 0.269], [W * 0.45, TOP], [-W * 0.45, TOP], [-W * 0.76, 0.269], [-W * 0.93, 0.254], [-W, EAVE]];
  const section: [number, number][] = [[-W, FLOOR], [W, FLOOR], ...roof];
  section.forEach((a, i) => {
    const b = section[(i + 1) % section.length];
    m.face([[a[0], -half, a[1]], [b[0], -half, b[1]], [b[0], half, b[1]], [a[0], half, a[1]]], a[1] >= EAVE && b[1] >= EAVE ? ROOF : STEEL);
  });
  m.face(section.map(([x, z]) => [x, -half, z] as V), STEEL);
  m.face([...section].reverse().map(([x, z]) => [x, half, z] as V), STEEL);

  const length = half * 2;
  const pitch = length / doors;
  const doorHalf = 0.043;
  const centres = Array.from({ length: doors }, (_, i) => -half + pitch * (i + 0.5));
  for (const s of [1, -1] as const) {
    // fluting along the lower body
    for (const z of [0.072, 0.087, 0.102]) m.side(s, -half + 0.004, half - 0.004, z, z + 0.005, FLUTE, 0.001);
    for (const y of centres) {
      m.side(s, y - doorHalf, y + doorHalf, FLOOR + 0.004, 0.205, DOOR, 0.0025);
      m.side(s, y - 0.002, y + 0.002, FLOOR + 0.004, 0.205, SEAM, 0.0035);
      for (const leaf of [-0.021, 0.021]) m.side(s, y + leaf - 0.014, y + leaf + 0.014, 0.12, 0.192, GLASS, 0.0035);
    }
    // wide windows between the doors, narrow ones at the ends of the car
    for (let i = 1; i < doors; i++) {
      const y = -half + pitch * i;
      const w = pitch / 2 - doorHalf - 0.016;
      m.side(s, y - w, y + w, 0.122, 0.192, GLASS, 0.003);
    }
    for (const y of [-half + (pitch / 2 - doorHalf) / 2, half - (pitch / 2 - doorHalf) / 2]) m.side(s, y - 0.022, y + 0.022, 0.122, 0.192, GLASS, 0.003);
    // side destination sign
    const sign = centres[Math.floor(doors / 2)] - pitch / 2;
    m.side(s, sign - 0.045, sign + 0.045, 0.202, 0.222, BLACK, 0.004);
    m.side(s, sign - 0.034, sign + 0.034, 0.209, 0.215, SIGN, 0.005);
  }
  for (const e of [1, -1] as const) {
    m.end(e, -W + 0.012, W - 0.012, 0.202, 0.256, BLACK, 0.002); // sign band
    m.end(e, -0.006, 0.072, 0.222, 0.233, SIGN, 0.003); // destination
    m.end(e, -0.042, 0.042, FLOOR + 0.008, 0.198, DOOR, 0.002);
    m.end(e, -0.028, 0.028, 0.118, 0.188, GLASS, 0.004);
    for (const x of [-0.096, 0.096]) {
      m.end(e, x - 0.04, x + 0.04, 0.112, 0.192, GLASS, 0.003);
      m.end(e, x - 0.022, x + 0.022, 0.076, 0.092, e === 1 ? HEAD : TAIL, 0.004);
    }
    m.end(e, -W, W, FLOOR, FLOOR + 0.012, BLACK, 0.004); // anticlimber
  }
  // roof air-conditioning units, trucks, underfloor equipment and couplers
  for (const y of [-half * 0.5, half * 0.5]) m.box(-0.078, 0.078, y - half * 0.3, y + half * 0.3, TOP - 0.004, TOP + 0.009, FLUTE);
  for (const y of [-half * 0.68, half * 0.68]) m.box(-0.115, 0.115, y - 0.08, y + 0.08, 0, FLOOR, UNDER);
  m.box(-0.095, 0.095, -half * 0.32, half * 0.32, 0.018, FLOOR, UNDER);
  m.box(-0.025, 0.025, -half - 0.022, half + 0.022, 0.035, 0.05, UNDER);
  return m.mesh();
}

/** The round route sign that New York cars carry on each end, plus a small one beside each end door. */
function signs(half: number) {
  const m = builder(half);
  for (const e of [1, -1] as const) m.disc(e, -e * 0.075, 0.229, 0.024, WHITE, 0.0045);
  for (const s of [1, -1] as const) m.side(s, -half + 0.012, -half + 0.036, 0.202, 0.224, WHITE, 0.004);
  return m.mesh();
}

const car = (half: number, doors: number) => ({ body: body(half, doors), signs: signs(half) });

/** A division (numbered lines and the 42 St shuttle): 51 ft cars. B division (lettered): 60 ft cars. */
export const CARS = { a: car(0.43, 3), b: car(0.5, 4) };
export const carOf = (routeId: string): keyof typeof CARS => (/^([1-7]X?|GS)$/.test(routeId) ? 'a' : 'b');
