"use client";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import L from "leaflet";
import {
  CircleMarker,
  Marker,
  Popup,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import type { ClusterProperties } from "supercluster";
import { createPointIndex, type ClusterPoint } from "@/lib/mapClusters";
interface Props<T extends ClusterPoint> {
  points: T[];
  enabled: boolean;
  color: string;
  radius?: number;
  pointColor?: (point: T) => string;
  label: (point: T) => string;
  informationLabel?: (point: T) => ReactNode;
  popup: (point: T) => ReactNode;
  onSelect?: (point: T) => void;
  photoSrc?: (point: T) => string | undefined;
  pin?: boolean;
}
function PhotoMarker({ lat, lng, src, children }: { lat: number; lng: number; src: string; children: ReactNode }) {
  const icon = useMemo(() => L.divIcon({
    className: "entrepreneur-photo-icon",
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    popupAnchor: [0, -40],
    html: `<span class="entrepreneur-photo-pin"><img src="${src.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)}" alt="" referrerpolicy="no-referrer"></span>`,
  }), [src]);
  return (
    <Marker position={[lat, lng]} icon={icon} eventHandlers={{
      add: (event) => {
        const image = (event.target as L.Marker).getElement()?.querySelector("img");
        if (!image) return;
        const loaded = () => { if (image.naturalWidth) image.classList.add("loaded"); };
        image.addEventListener("load", loaded, { once: true });
        if (image.complete) loaded();
      },
    }}>{children}</Marker>
  );
}
function ClusterMembers<T extends ClusterPoint>({
  count,
  getPoints,
  label,
  popup,
  onSelect,
}: {
  count: number;
  getPoints: (limit: number, offset: number) => T[];
  label: (p: T) => string;
  popup: (p: T) => ReactNode;
  onSelect?: (p: T) => void;
}) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<T>();
  const limit = 20;
  return (
    <div className="cluster-members">
      {selected ? (
        <>
          <button onClick={() => setSelected(undefined)}>Înapoi la grup</button>
          {popup(selected)}
        </>
      ) : (
        <>
          <b>{count} înregistrări în grup</b>
          {getPoints(limit, page * limit).map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setSelected(p);
                onSelect?.(p);
              }}
            >
              {label(p)}
            </button>
          ))}
          {count > limit && (
            <div className="btn-row">
              <button disabled={!page} onClick={() => setPage((p) => p - 1)}>
                Înapoi
              </button>
              <span>
                {page + 1} / {Math.ceil(count / limit)}
              </span>
              <button
                disabled={(page + 1) * limit >= count}
                onClick={() => setPage((p) => p + 1)}
              >
                Înainte
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const clusterIconCache = new Map<string, L.DivIcon>();
function getClusterIcon(color: string, count: number, text: string | number) {
  const outer = Math.round(Math.min(48, 30 + Math.log2(Math.max(2, count)) * 2.1));
  const inner = outer - 8;
  const key = `${color}:${outer}:${text}`;
  let icon = clusterIconCache.get(key);
  if (!icon) {
    const safeText = String(text).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
    );
    const safeColor = color.replace(/[^#a-zA-Z0-9(),.% -]/g, "");
    icon = L.divIcon({
      className: "map-cluster-icon",
      iconSize: [outer, outer],
      iconAnchor: [outer / 2, outer / 2],
      popupAnchor: [0, -inner / 2],
      html: `<span class="map-cluster-halo" style="--cluster-color:${safeColor};width:${outer}px;height:${outer}px"><span class="map-cluster-core" style="width:${inner}px;height:${inner}px">${safeText}</span></span>`,
    });
    clusterIconCache.set(key, icon);
  }
  return icon;
}

// Popup portals otherwise build hidden details for every marker during every map render.
function DeferredPopup({ children, offset }: { children: () => ReactNode; offset?: L.PointExpression }) {
  const [open, setOpen] = useState(false);
  const events = useMemo(() => ({ add: () => setOpen(true), remove: () => setOpen(false) }), []);
  return <Popup eventHandlers={events} {...(offset ? { offset } : {})}>{open ? children() : null}</Popup>;
}
export default function PointClusterLayer<T extends ClusterPoint>({
  points,
  enabled,
  color,
  radius = 5,
  pointColor,
  label,
  informationLabel,
  popup,
  onSelect,
  photoSrc,
  pin = false,
}: Props<T>) {
  const map = useMap();
  const index = useMemo(() => createPointIndex(points), [points]);
  const [viewport, setViewport] = useState(() => ({
    zoom: map.getZoom(),
    bounds: map.getBounds(),
  }));
  useMapEvents({
    moveend: () =>
      setViewport({ zoom: map.getZoom(), bounds: map.getBounds() }),
  });
  const byId = useMemo(() => new Map(points.map((p) => [p.id, p])), [points]);
  const nodes = useMemo(() => enabled
    ? index.getClusters(
        [
          viewport.bounds.getWest(),
          viewport.bounds.getSouth(),
          viewport.bounds.getEast(),
          viewport.bounds.getNorth(),
        ],
        Math.floor(viewport.zoom),
      )
    : points.filter((p) => viewport.bounds.contains([p.lat, p.lng])).map((p) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
        properties: { id: p.id },
      })), [enabled, index, viewport, points]);
  return (
    <>
      {nodes.map((node, nodeIndex) => {
        const properties = node.properties;
        if ("cluster" in properties && properties.cluster) {
          const c = properties as ClusterProperties;
          return (
            <Marker
              key={`cluster-${c.cluster_id}`}
              position={[
                node.geometry.coordinates[1],
                node.geometry.coordinates[0],
              ]}
              icon={getClusterIcon(color, c.point_count, c.point_count_abbreviated)}
              eventHandlers={{
                click: () => {
                  const zoom = Math.min(
                    map.getMaxZoom() ?? 19,
                    index.getClusterExpansionZoom(c.cluster_id),
                    19,
                  );
                  if (zoom > map.getZoom())
                    map.setView(
                      [
                        node.geometry.coordinates[1],
                        node.geometry.coordinates[0],
                      ],
                      zoom,
                    );
                },
              }}
            >
              <DeferredPopup>{() => (
                <ClusterMembers
                  count={c.point_count}
                  getPoints={(limit, offset) => index.getLeaves(c.cluster_id, limit, offset)
                    .map((p) => byId.get(p.properties.id)).filter((p): p is T => !!p)}
                  label={label}
                  popup={popup}
                  onSelect={onSelect}
                />
              )}</DeferredPopup>
            </Marker>
          );
        }
        const p = byId.get((properties as { id: string }).id);
        if (!p) return null;
        const photo = viewport.zoom >= 12 && nodeIndex < 80 ? photoSrc?.(p) : undefined;
        if (photo) return (
          <PhotoMarker key={p.id} lat={p.lat} lng={p.lng} src={photo}>
            <DeferredPopup>{() => popup(p)}</DeferredPopup>
          </PhotoMarker>
        );
        const pointRadius = pin ? 13 : radius;
        const center = pin
          ? map.layerPointToLatLng(map.latLngToLayerPoint([p.lat, p.lng]).subtract([0, pointRadius]))
          : L.latLng(p.lat, p.lng);
        return (
          <CircleMarker
            key={p.id}
            center={center}
            radius={pointRadius}
            pathOptions={{
              color: "#fff",
              weight: 1.5,
              fillColor: pointColor?.(p) ?? color,
              fillOpacity: 0.9,
              className: pin ? "entrepreneur-pin" : undefined,
            }}
            eventHandlers={{ click: () => onSelect?.(p) }}
          >
            {informationLabel && viewport.zoom >= 10 && (
              <Tooltip permanent direction="top" className="community-map-label" offset={[0, -6]}>
                {informationLabel(p)}
              </Tooltip>
            )}
            <DeferredPopup offset={pin ? [0, -pointRadius] : undefined}>{() => popup(p)}</DeferredPopup>
          </CircleMarker>
        );
      })}
    </>
  );
}
