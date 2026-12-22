/** A low-poly train: a slab with a pointed nose, length 1 along +y (forward). */
function build() {
  const w = 0.2;
  const h = 0.24;
  // outline, counter-clockwise seen from above
  const outline: [number, number][] = [[-w, -0.5], [w, -0.5], [w, 0.26], [0, 0.5], [-w, 0.26]];
  const positions: number[] = [];
  const normals: number[] = [];
  const tri = (a: number[], b: number[], c: number[], n: number[]) => {
    positions.push(...a, ...b, ...c);
    normals.push(...n, ...n, ...n);
  };
  for (let i = 1; i < outline.length - 1; i++) {
    tri([...outline[0], h], [...outline[i], h], [...outline[i + 1], h], [0, 0, 1]);
  }
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len, 0];
    tri([...a, 0], [...b, 0], [...b, h], n);
    tri([...a, 0], [...b, h], [...a, h], n);
  });
  return {
    attributes: {
      POSITION: { size: 3, value: new Float32Array(positions) },
      NORMAL: { size: 3, value: new Float32Array(normals) },
      TEXCOORD_0: { size: 2, value: new Float32Array((positions.length / 3) * 2) },
    },
  };
}
export const trainMesh = build();
