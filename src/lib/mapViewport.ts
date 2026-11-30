import type { Geometry } from "geojson";
import { geometryBounds, type GeometryBounds } from "./geometryBounds";

type IndexedGeometry<T> = {
  value: T;
  bounds: GeometryBounds;
  order: number;
};

/** The index keeps original ordering for overlapping administrative outlines. */
export function createViewportIndex<T>(
  values: T[],
  geometry: (value: T) => Geometry,
) {
  const entries: IndexedGeometry<T>[] = [];
  const outsideWorld: IndexedGeometry<T>[] = [];
  values.forEach((value, order) => {
    const bounds = geometryBounds(geometry(value));
    if (bounds) {
      const entry = { value, bounds, order };
      if (bounds[0][1] < -180 || bounds[1][1] > 180) outsideWorld.push(entry);
      else entries.push(entry);
    }
  });
  entries.sort((a, b) => a.bounds[0][1] - b.bounds[0][1]);

  return {
    query(viewport: GeometryBounds): T[] {
      const [[south, west], [north, east]] = viewport;
      const width = east - west;
      const intervals: [number, number][] = [];
      if (width >= 360) {
        intervals.push([-180, 180]);
      } else {
        const normalizedWest = ((west + 180) % 360 + 360) % 360 - 180;
        const normalizedEast = normalizedWest + width;
        intervals.push([normalizedWest, Math.min(normalizedEast, 180)]);
        if (normalizedEast > 180) intervals.push([-180, normalizedEast - 360]);
      }

      const visible = new Set<IndexedGeometry<T>>();
      for (const entry of outsideWorld) {
        if (entry.bounds[0][0] <= north && entry.bounds[1][0] >= south) visible.add(entry);
      }
      for (const [left, right] of intervals) {
        for (const entry of entries) {
          if (entry.bounds[0][1] > right) break;
          if (
            entry.bounds[1][1] >= left &&
            entry.bounds[0][0] <= north &&
            entry.bounds[1][0] >= south
          ) visible.add(entry);
        }
      }
      return [...visible].sort((a, b) => a.order - b.order).map((entry) => entry.value);
    },
  };
}
