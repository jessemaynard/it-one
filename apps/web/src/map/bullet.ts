/** Route bullets (a filled circle with the line's letter or number) drawn once per line and cached. */
type RGBA = [number, number, number, number];
interface Icon { id: string; url: string; width: number; height: number }

const cache = new Map<string, Icon>();
const css = ([r, g, b, a]: RGBA) => `rgba(${r},${g},${b},${a / 255})`;

export function bulletIcon(label: string, fill: RGBA, ink: RGBA): Icon {
  const id = `${label}|${css(fill)}|${css(ink)}`;
  let icon = cache.get(id);
  if (icon) return icon;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 3, 0, 2 * Math.PI);
  g.fillStyle = css(fill);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(255,255,255,0.92)';
  g.stroke();
  g.fillStyle = css(ink);
  g.font = `bold ${label.length > 2 ? 24 : label.length > 1 ? 30 : 39}px Helvetica, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, size / 2, size / 2 + 2);
  icon = { id, url: canvas.toDataURL(), width: size, height: size };
  cache.set(id, icon);
  return icon;
}
