/** A place on the ground, in degrees, and how far off the phone thinks it may be, in metres. */
export type Spot = { lat: number; lon: number };

const EARTH = 6_371_008.8;
const SQUARE_METRES_PER_ACRE = 4046.8564224;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres east and north of `from`. A field is small enough to treat as flat. */
const metres = (from: Spot, to: Spot): [number, number] => [radians(to.lon - from.lon) * Math.cos(radians(from.lat)) * EARTH, radians(to.lat - from.lat) * EARTH];
export const distance = (a: Spot, b: Spot) => Math.hypot(...metres(a, b));

/** The area inside the walked line in acres, closing it from the last spot to the first. */
export function acresInside(spots: Spot[]): number {
  if (spots.length < 3) return 0;
  const points = spots.map((spot) => metres(spots[0]!, spot));
  const twice = points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length]!;
    return sum + x * nextY - nextX * y;
  }, 0);
  return Math.abs(twice) / 2 / SQUARE_METRES_PER_ACRE;
}
