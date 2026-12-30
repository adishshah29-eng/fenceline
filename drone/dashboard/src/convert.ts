// The only place where site positions become Three.js positions.
// Site: x is east, y is north, altitude is up. Three.js: y is up and z points south.

export function toThree(x: number, y: number, altitude: number): [number, number, number] {
  return [x, altitude, -y]
}

/** Compass degrees (clockwise from north) to a turn around Three.js's y axis, for a model facing north. */
export function headingToTurn(degrees: number): number {
  return (-degrees * Math.PI) / 180
}
