/**
 * A representative New York subway car: stainless-steel body, window band, four door pairs a side,
 * end doors, lamps and trucks. It is illustrative only; the feeds do not say which car type runs a trip.
 * Length 1 along +y (forward), z up.
 *
 * `trainBody` carries its own vertex colours. `trainAccent` is white and takes the line colour: a roof
 * panel, the band above the windows and the end signs, so a car can be told apart from above.
 */
type V = [number, number, number];
type RGB = [number, number, number];

const STEEL: RGB = [0.8, 0.82, 0.85];
const ROOF: RGB = [0.62, 0.65, 0.7];
const DOOR: RGB = [0.66, 0.69, 0.74];
const GLASS: RGB = [0.1, 0.14, 0.21];
const UNDER: RGB = [0.16, 0.17, 0.2];
const HEAD: RGB = [1, 0.97, 0.82];
const TAIL: RGB = [0.85, 0.12, 0.1];
const WHITE: RGB = [1, 1, 1];

const W = 0.155; // half width
const EAVE = 0.235;
const TOP = 0.275;

function builder() {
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
    const y = e * (0.5 + out);
    const [a, b] = e === 1 ? [x1, x0] : [x0, x1];
    face([[a, y, z0], [b, y, z0], [b, y, z1], [a, y, z1]], color);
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
  return { face, side, end, box, mesh };
}

function body() {
  const m = builder();
  const floor = 0.055;
  // cross-section with a rounded roof, counter-clockwise seen from the back
  const section: [number, number][] = [[-W, floor], [W, floor], [W, EAVE], [W * 0.68, TOP], [-W * 0.68, TOP], [-W, EAVE]];
  section.forEach((a, i) => {
    const b = section[(i + 1) % section.length];
    m.face([[a[0], -0.5, a[1]], [b[0], -0.5, b[1]], [b[0], 0.5, b[1]], [a[0], 0.5, a[1]]], a[1] >= EAVE && b[1] >= EAVE ? ROOF : STEEL);
  });
  m.face(section.map(([x, z]) => [x, -0.5, z] as V), STEEL);
  m.face([...section].reverse().map(([x, z]) => [x, 0.5, z] as V), STEEL);

  for (const s of [1, -1] as const) {
    const doors = [-0.36, -0.12, 0.12, 0.36];
    for (const y of doors) {
      m.side(s, y - 0.045, y + 0.045, floor + 0.005, 0.2, DOOR, 0.002);
      for (const half of [-0.022, 0.022]) m.side(s, y + half - 0.014, y + half + 0.014, 0.125, 0.185, GLASS, 0.004);
    }
    // windows between the doors, and a small one at each end
    for (const y of [-0.24, 0, 0.24]) m.side(s, y - 0.062, y + 0.062, 0.125, 0.19, GLASS, 0.003);
    for (const y of [-0.45, 0.45]) m.side(s, y - 0.028, y + 0.028, 0.125, 0.19, GLASS, 0.003);
    m.side(s, -0.49, 0.49, 0.082, 0.092, ROOF, 0.003); // fluting below the windows
  }
  for (const e of [1, -1] as const) {
    m.end(e, -0.045, 0.045, floor + 0.01, 0.21, DOOR, 0.002);
    m.end(e, -0.028, 0.028, 0.125, 0.19, GLASS, 0.004);
    for (const x of [-0.1, 0.1]) {
      m.end(e, x - 0.038, x + 0.038, 0.125, 0.19, GLASS, 0.003);
      m.end(e, x - 0.018, x + 0.018, 0.075, 0.1, e === 1 ? HEAD : TAIL, 0.004);
    }
  }
  // roof air-conditioning units, trucks and underfloor equipment
  for (const y of [-0.27, 0.27]) m.box(-0.08, 0.08, y - 0.12, y + 0.12, TOP, TOP + 0.018, DOOR);
  for (const y of [-0.34, 0.34]) m.box(-0.12, 0.12, y - 0.085, y + 0.085, 0, floor, UNDER);
  m.box(-0.1, 0.1, -0.16, 0.16, 0.02, floor, UNDER);
  return m.mesh();
}

function accent() {
  const m = builder();
  m.box(-0.075, 0.075, -0.13, 0.13, TOP, TOP + 0.012, WHITE); // roof panel between the units
  for (const s of [1, -1] as const) m.side(s, -0.49, 0.49, 0.202, 0.228, WHITE, 0.004);
  for (const e of [1, -1] as const) m.end(e, -0.09, 0.09, 0.212, 0.258, WHITE, 0.005);
  return m.mesh();
}

export const trainBody = body();
export const trainAccent = accent();
