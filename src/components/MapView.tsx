"use client";
import PointClusterLayer from "./PointClusterLayer";
import type { GeometryEditRequest } from "./GeometryEditLayer";
import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  MapContainer,
  TileLayer,
  LayersControl,
  GeoJSON,
  CircleMarker,
  LayerGroup,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import "leaflet/dist/leaflet.css";
import type {} from "@geoman-io/leaflet-geoman-free";
import { geometryBounds } from "@/lib/geometryBounds";
import { createViewportIndex } from "@/lib/mapViewport";
import { romaCensusPopulation } from "@/lib/demographics";

import type { Community, DB } from "@/lib/types";
import {
  COUNTRY_LABELS,
  KIND_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
} from "@/lib/types";
import type { OverlapRow } from "@/lib/overlap";
import { validLatLng } from "@/lib/geo";
import { groupBoundaryRecords, BOUNDARY_SCOPE_LABELS } from "@/lib/boundaries";
const DrawControl = dynamic(() => import("./MapDrawControl"), { ssr: false });
const GeometryEditLayer = dynamic(() => import("./GeometryEditLayer"), { ssr: false });
/** CARTO raster basemaps require a key since 2026; without one the Esri map stays the default. */
const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_BASEMAP_KEY ?? "";

export type DrawShape = "CircleMarker" | "Line" | "Polygon" | "Rectangle";
export type Focus = {
  bounds?: [[number, number], [number, number]];
  lat?: number;
  lng?: number;
  zoom?: number;
  nonce: number;
};

interface Props {
  canDraw?: boolean;
  clusterPoints?: boolean;
  /** Fill outlines with diagonal hatching in the status colour instead of a flat tint. */
  hatched?: boolean;
  editRequest?: GeometryEditRequest;
  onGeometryChange?: (geometry: Geometry) => void;
  proposalMode?: boolean;
  previewGeometry?: Geometry;
  db: DB;
  loading: boolean;
  showLabels: boolean;
  selectedId?: string;
  focus?: Focus;
  drawRequest?: { shape: DrawShape; nonce: number };
  overlap?: OverlapRow[];
  onCreateShape: (geometry: Geometry) => void;
  onSelectCommunity: (id: string) => void;
  placementId?: string;
  onPlaceEntrepreneur?: (id: string, lat: number, lng: number) => void;
}

const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

const COLORS = {
  validat: "#336e63",
  propus: "#bf661c",
  de_validat: "#ca7e31",
  sub_prag: "#64748b",
  selected: "#1d4ed8",
  mixed: "#9c9ca6",
  entrepreneur: "#386d9b",
  client: "#a95068",
  both: "#16a34a",
  clientsOnly: "#ea580c",
  communitiesOnly: "#64748b",
};

function FocusControl({ focus }: { focus?: Focus }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    if (focus.bounds)
      map.fitBounds(focus.bounds, {
        maxZoom: focus.zoom ?? 17,
        padding: [40, 40],
        animate: false,
      });
    else if (focus.lat !== undefined && focus.lng !== undefined)
      map.setView([focus.lat, focus.lng], focus.zoom ?? 15, { animate: false });
  }, [map, focus]);
  return null;
}

function EntrepreneurPlacement({ id, onPlace }: {
  id?: string;
  onPlace?: (id: string, lat: number, lng: number) => void;
}) {
  const map = useMapEvents({
    click: (event) => {
      if (id && onPlace) {
        const point = event.latlng.wrap();
        onPlace(id, point.lat, point.lng);
      }
    },
  });
  useEffect(() => {
    const container = map.getContainer();
    container.classList.toggle("entrepreneur-placement-mode", !!id);
    if (!id || !onPlace) return () => container.classList.remove("entrepreneur-placement-mode");
    const dragover = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("application/x-redi-entrepreneur")) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }
    };
    const drop = (event: DragEvent) => {
      if (event.dataTransfer?.getData("application/x-redi-entrepreneur") !== id) return;
      event.preventDefault();
      const point = map.mouseEventToLatLng(event).wrap();
      onPlace(id, point.lat, point.lng);
    };
    container.addEventListener("dragover", dragover);
    container.addEventListener("drop", drop);
    return () => {
      container.classList.remove("entrepreneur-placement-mode");
      container.removeEventListener("dragover", dragover);
      container.removeEventListener("drop", drop);
    };
  }, [map, id, onPlace]);
  return null;
}

function DataExtent({ communities, loading, focus }: { communities: Community[]; loading: boolean; focus?: Focus }) {
  const interacted = useRef(false);
  const fitted = useRef(false);
  const map = useMapEvents({
    dragstart: () => { interacted.current = true; },
    zoomstart: () => { interacted.current = true; },
  });
  useEffect(() => {
    if (loading || fitted.current || interacted.current || focus) return;
    const bounds = L.latLngBounds([]);
    for (const community of communities) {
      if (!community.geometry) continue;
      const extent = geometryBounds(community.geometry);
      if (extent) bounds.extend(extent);
    }
    if (bounds.isValid()) {
      fitted.current = true;
      map.fitBounds(bounds, { padding: [35, 35], maxZoom: 11, animate: false });
    }
  }, [map, communities, loading, focus]);
  return null;
}

const emptyFeatures: FeatureCollection = { type: "FeatureCollection", features: [] };

// Keep existing Leaflet layers when pages arrive or the viewport changes.
function CommunityGeoJSON({
  data,
  recordsById,
  style,
  informationLabel,
  ...props
}: ComponentProps<typeof GeoJSON> & {
  data: FeatureCollection;
  recordsById: Map<string, Community>;
  informationLabel?: (records: Community[]) => ReactNode;
}) {
  const map = useMap();
  const viewportBounds = () => {
    const bounds = map.getBounds().pad(0.25);
    return [[bounds.getSouth(), bounds.getWest()], [bounds.getNorth(), bounds.getEast()]] as [[number, number], [number, number]];
  };
  const [viewport, setViewport] = useState(viewportBounds);
  useMapEvents({ moveend: () => setViewport(viewportBounds()) });
  const index = useMemo(
    () => createViewportIndex(data.features.filter((f) => f.geometry), (f) => f.geometry),
    [data],
  );
  const visible = useMemo(() => index.query(viewport), [index, viewport]);
  const layer = useRef<L.GeoJSON>(null);
  const layers = useRef(new Map<string, { layer: L.GeoJSON; geometry: Geometry; records: (Community | undefined)[] }>());
  const previousStyle = useRef(style);
  useEffect(() => {
    const parent = layer.current;
    if (!parent) return;
    Object.assign(parent.options, props, { style });
    const wanted = new Set(visible.map((f) => String(f.id)));
    let orderChanged = false;
    for (const [id, entry] of layers.current) {
      if (!wanted.has(id)) {
        parent.removeLayer(entry.layer);
        layers.current.delete(id);
        orderChanged = true;
      }
    }
    for (const feature of visible) {
      const id = String(feature.id);
      const records = (feature.properties?.ids ?? []).map((recordId: string) => recordsById.get(recordId));
      const existing = layers.current.get(id);
      if (existing && existing.geometry === feature.geometry &&
        existing.records.length === records.length &&
        existing.records.every((record, i) => record === records[i])) continue;
      if (existing) parent.removeLayer(existing.layer);
      const child = L.geoJSON(feature, parent.options);
      parent.addLayer(child);
      layers.current.set(id, { layer: child, geometry: feature.geometry, records });
      orderChanged = true;
    }
    if (style && previousStyle.current !== style) {
      for (const entry of layers.current.values()) entry.layer.setStyle(style);
    }
    previousStyle.current = style;
    if (orderChanged) {
      const bringForward = (child: L.Layer) => {
        if (child instanceof L.LayerGroup) child.eachLayer(bringForward);
        else if (child instanceof L.Path) child.bringToFront();
      };
      for (const feature of visible) {
        layers.current.get(String(feature.id))?.layer.eachLayer(bringForward);
      }
    }
  }, [visible, recordsById, props, style]);
  return (
    <>
      <GeoJSON {...props} ref={layer} data={emptyFeatures} />
      {informationLabel && map.getZoom() >= 10 && visible.map((feature) => {
        const bounds = geometryBounds(feature.geometry);
        const records = (feature.properties?.ids ?? [])
          .map((id: string) => recordsById.get(id))
          .filter((record: Community | undefined): record is Community => !!record);
        if (!bounds || !records.length) return null;
        return (
          <CircleMarker
            key={`label-${String(feature.id)}`}
            center={[(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2]}
            radius={0}
            interactive={false}
            pathOptions={{ opacity: 0, fillOpacity: 0 }}
          >
            <Tooltip permanent direction="center" className="community-map-label">
              {informationLabel(records)}
            </Tooltip>
          </CircleMarker>
        );
      })}
    </>
  );
}

const TOOLTIP_FIELDS = [
  "Pop. totala",
  "Romi recens.",
  "Romi alte surse",
  "Prag REDI",
  "Status REDI",
  "campanie REDI health",
  "Observatii / validare",
];
const row = (label: string, value: unknown) =>
  value === undefined || value === null || value === ""
    ? ""
    : `<div class="tt-row"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;

/** Hover card: everything this viewer is allowed to see about the record(s) under the cursor. */
function communityTooltip(records: Community[], entrepreneurs: Map<string, number>) {
  const c = records[0];
  const place = [c.locality, c.county, COUNTRY_LABELS[c.country] ?? c.country]
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .join(", ");
  const boundary = c.boundary
    ? `<div class="tt-note">${esc(BOUNDARY_SCOPE_LABELS[c.boundary.scope])}: ${esc(c.boundary.name)} · geoBoundaries ${esc(c.boundary.year)}. Limită administrativă, nu granița comunității.</div>`
    : "";
  if (records.length > 1)
    return `<div class="community-tt">
      <strong>${esc(c.boundary?.name ?? c.name)}</strong>
      <div class="tt-sub">${records.length} comunități în acest contur</div>
      <ul>${records
        .slice(0, 8)
        .map((r) => `<li><span class="tt-dot status-${esc(r.status)}"></span>${esc(r.name)} · ${esc(STATUS_LABELS[r.status])}${r.extra?.["Romi recens."] ? ` · ${esc(r.extra["Romi recens."])} romi` : ""}</li>`)
        .join("")}${records.length > 8 ? `<li>… și încă ${records.length - 8}</li>` : ""}</ul>
      ${boundary}
      <div class="tt-hint">Click pentru a alege o localitate.</div>
    </div>`;
  const extras = TOOLTIP_FIELDS.map((k) => row(k, c.extra?.[k])).join("");
  return `<div class="community-tt">
    <strong>${esc(c.name)}</strong>
    <div class="tt-sub"><span class="tt-dot status-${esc(c.status)}"></span>${esc(STATUS_LABELS[c.status])} · ${esc(KIND_LABELS[c.kind])}</div>
    ${place ? `<div class="tt-place">${esc(place)}</div>` : ""}
    ${row("Clasificare", c.classification)}
    ${row("SIRUTA", c.siruta)}
    ${row("Populație estimată", c.population)}
    ${extras}
    ${entrepreneurs.has(c.id) ? row("Antreprenori", entrepreneurs.get(c.id)) : ""}
    ${row("Sursă", SOURCE_LABELS[c.source])}
    ${c.extra?._sourceSheet ? row("Foaie sursă", `${c.extra._sourceSheet}${c.extra._sourceRow ? `, rând ${c.extra._sourceRow}` : ""}`) : ""}
    ${boundary}
  </div>`;
}

/**
 * Canvas renderer that understands hatch fills: a path whose fillColor is "url(#hatch-<tone>)" is
 * filled with diagonal stripes in that tone's colour. Keeping every outline on one canvas stays fast
 * with thousands of outlines, where an SVG pattern layer would make panning and zooming sluggish.
 */
const hatchTiles = new Map<string, HTMLCanvasElement>();
function hatchTile(color: string) {
  let tile = hatchTiles.get(color);
  if (!tile) {
    tile = document.createElement("canvas");
    tile.width = tile.height = 8;
    const g = tile.getContext("2d")!;
    g.strokeStyle = color;
    g.lineWidth = 2.5;
    g.beginPath();
    for (const [x1, y1, x2, y2] of [[-4, 4, 4, -4], [0, 8, 8, 0], [4, 12, 12, 4]]) {
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
    }
    g.stroke();
    hatchTiles.set(color, tile);
  }
  return tile;
}
type CanvasCircle = L.CircleMarker & {
  _point: L.Point;
  _radius: number;
  _empty(): boolean;
};
type CanvasInternals = {
  _ctx: CanvasRenderingContext2D;
  _drawing: boolean;
  _fillStroke(ctx: CanvasRenderingContext2D, layer: L.Path): void;
  _updateCircle(layer: CanvasCircle): void;
};
const baseFillStroke = (L.Canvas.prototype as unknown as CanvasInternals)._fillStroke;
const baseUpdateCircle = (L.Canvas.prototype as unknown as CanvasInternals)._updateCircle;
const HatchCanvas = L.Canvas.extend({
  _updateCircle(this: L.Canvas, layer: CanvasCircle) {
    if (layer.options.className !== "entrepreneur-pin")
      return baseUpdateCircle.call(this, layer);
    const canvas = this as unknown as CanvasInternals;
    if (!canvas._drawing || layer._empty()) return;
    const ctx = canvas._ctx;
    const { x, y } = layer._point;
    const r = layer._radius;
    ctx.beginPath();
    ctx.moveTo(x, y + r);
    ctx.bezierCurveTo(x - r * 0.2, y + r * 0.7, x - r * 0.75, y + r * 0.2, x - r * 0.75, y - r * 0.25);
    ctx.bezierCurveTo(x - r * 0.75, y - r * 1.25, x + r * 0.75, y - r * 1.25, x + r * 0.75, y - r * 0.25);
    ctx.bezierCurveTo(x + r * 0.75, y + r * 0.2, x + r * 0.2, y + r * 0.7, x, y + r);
    ctx.closePath();
    canvas._fillStroke(ctx, layer);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x, y - r * 0.25, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  },
  _fillStroke(this: L.Canvas, ctx: CanvasRenderingContext2D, layer: L.Path) {
    const options = layer.options;
    const tone = typeof options.fillColor === "string" && options.fillColor.match(/^url\(#hatch-(\w+)\)$/)?.[1];
    if (!tone) return baseFillStroke.call(this, ctx, layer);
    const original = options.fillColor;
    const color = COLORS[tone as keyof typeof COLORS] ?? options.color ?? "#000";
    // ctx.fillStyle accepts a pattern; Leaflet assigns fillColor to it as is.
    (options as { fillColor: unknown }).fillColor = ctx.createPattern(hatchTile(color), "repeat");
    baseFillStroke.call(this, ctx, layer);
    options.fillColor = original;
  },
});

/** Reports the zoom level after each zoom, so outline strokes can thin out when zoomed out. */
function ZoomWatcher({ onZoom }: { onZoom: (zoom: number) => void }) {
  const map = useMapEvents({ zoomend: () => onZoom(map.getZoom()) });
  return null;
}

/** Outline stroke scale: hairlines at country level, full weight from city level. */
function strokeScale(zoom: number) {
  return zoom <= 5 ? 0.35 : zoom <= 6 ? 0.5 : zoom <= 7 ? 0.7 : zoom <= 8 ? 0.85 : 1;
}

function communityPopup(c: Community, entrepreneurs: number) {
  return `<div class="pop">
    <strong>${esc(c.name)}</strong>
    <div>${esc(KIND_LABELS[c.kind])} · ${esc(STATUS_LABELS[c.status])}</div>
    <div>${esc([c.locality, c.county, c.country].filter(Boolean).join(", "))}</div>
    ${c.siruta ? `<div>SIRUTA: ${esc(c.siruta)}</div>` : ""}
    ${c.population ? `<div>Populație estimată: ${esc(c.population)}</div>` : ""}
    <div>Antreprenori: ${entrepreneurs}</div>
    <div class="muted">Sursa: ${esc(SOURCE_LABELS[c.source])}</div>
    ${c.boundary ? `<div><b>${esc(BOUNDARY_SCOPE_LABELS[c.boundary.scope])}: ${esc(c.boundary.name)}</b></div><div class="muted">Limită administrativă · sursă ${esc(c.boundary.year)}. Nu reprezintă granița comunității Roma.</div>` : c.locationAccuracy ? '<div class="muted">Centre orientativ, nu limite ale comunității.</div>' : ""}
    ${[
      "Pop. totala",
      "Romi recens.",
      "Romi alte surse",
      "Prag REDI",
      "campanie REDI health",
    ]
      .filter((k) => c.extra?.[k])
      .map((k) => `<div>${esc(k)}: ${esc(c.extra![k])}</div>`)
      .join("")}
    <div class="muted">Toate detaliile sunt disponibile în panoul comunității.</div>
  </div>`;
}

function MapView(props: Props) {
  const { db, selectedId, overlap } = props;
  const hatched = props.hatched === true;
  const [zoom, setZoom] = useState(7);
  const stroke = strokeScale(zoom);
  const renderer = useMemo(() => new (HatchCanvas as unknown as typeof L.Canvas)({ padding: 0.5 }), []);
  const restFill = (region: boolean, hatch = hatched) =>
    hatch ? (region ? 0.35 : 0.6) : region ? 0.07 : 0.16;
  const onSelect = useRef(props.onSelectCommunity);
  useEffect(() => {
    onSelect.current = props.onSelectCommunity;
  }, [props.onSelectCommunity]);

  const entrepreneurCount = useMemo(() => {
    const m = new Map<string, number>();
    db.entrepreneurs.forEach(
      (e) =>
        e.communityId && m.set(e.communityId, (m.get(e.communityId) ?? 0) + 1),
    );
    return m;
  }, [db.entrepreneurs]);
  const entrepreneurCountRef = useRef(entrepreneurCount);
  useEffect(() => {
    entrepreneurCountRef.current = entrepreneurCount;
  }, [entrepreneurCount]);

  const communityFC = useMemo<FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: groupBoundaryRecords(
        db.communities.filter((c) => c.geometry?.type !== "Point"),
      ).map((group) => ({
        type: "Feature",
        id: group[0].boundary ? `boundary:${group[0].boundary.id}` : `community:${group[0].id}`,
        geometry: group[0].geometry!,
        properties: { ids: group.map((c) => c.id) },
      })),
    }),
    [db.communities],
  );
  const byId = useMemo(
    () => new Map(db.communities.map((c) => [c.id, c])),
    [db.communities],
  );
  const communityName = (id?: string) => (id ? byId.get(id)?.name : undefined);
  const informationLabel = (records: Community[]) => (
    <div>
      {records.map((record) => {
        const roma = romaCensusPopulation(record);
        return (
          <div key={record.id}>
            <strong>{record.name}</strong>
            <span>Romi recensământ: {roma === undefined ? "N/D" : roma.toLocaleString("ro-RO")}</span>
            <span>Antreprenori vizibili: {(entrepreneurCount.get(record.id) ?? 0).toLocaleString("ro-RO")}</span>
          </div>
        );
      })}
    </div>
  );

  const communityStyle = useCallback(
    (f?: Feature) => {
      const records = (f?.properties?.ids ?? [])
        .map((id: string) => byId.get(id))
        .filter(Boolean) as Community[];
      const c =
        records.find((c) => c.id === selectedId) ?? records[0];
      const sel = records.some((c) => c.id === selectedId);
      const mixed = new Set(records.map((c) => c.status)).size > 1;
      const tone = sel
        ? "selected"
        : mixed
          ? "mixed"
          : (c?.status ?? "validat");
      // Outlines still awaiting validation are always hatched, so they stand out without the toggle.
      const hatch = hatched || (!mixed && c?.status === "de_validat");
      return {
        color: COLORS[tone],
        fillColor: hatch ? `url(#hatch-${tone})` : COLORS[tone],
        weight: sel ? 3.5 * Math.max(stroke, 0.7) : 1.5 * stroke,
        smoothFactor: zoom <= 7 ? 1.5 : 1,
        opacity: sel ? 0.95 : 0.45 + 0.5 * stroke,
        fillOpacity: sel
          ? hatch
            ? 0.9
            : 0.28
          : restFill(c?.boundary?.scope === "region", hatch),
        dashArray:
          c?.boundary && c.boundary.scope !== "locality"
            ? "12 6"
            : c?.status === "propus"
              ? "4 4"
              : undefined,
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restFill depends only on hatched
    [byId, selectedId, hatched, stroke],
  );
  const styleRef = useRef(communityStyle);
  useEffect(() => {
    styleRef.current = communityStyle;
  }, [communityStyle]);
  const selectedRef = useRef(selectedId);
  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);
  const communityPoints = useMemo(
    () =>
      db.communities
        .filter((c) => c.geometry?.type === "Point")
        .map((c) => ({
          ...c,
          lat: (c.geometry as GeoJSON.Point).coordinates[1],
          lng: (c.geometry as GeoJSON.Point).coordinates[0],
        })),
    [db.communities],
  );
  const businessPoints = useMemo(
    () =>
      db.entrepreneurs
        .filter((e) => validLatLng(e.lat, e.lng))
        .map((e) => ({ ...e, lat: e.lat!, lng: e.lng! })),
    [db.entrepreneurs],
  );
  const clientPoints = useMemo(
    () =>
      db.clients
        .filter((c) => validLatLng(c.lat, c.lng))
        .map((c) => ({ ...c, lat: c.lat!, lng: c.lng! })),
    [db.clients],
  );
  const maxClients = Math.max(1, ...(overlap ?? []).map((r) => r.clients));

  return (
    <MapContainer
      center={[45.9432, 24.9668]}
      zoom={7}
      preferCanvas
      renderer={renderer}
      className="map"
      zoomControl
      maxZoom={19}
    >
      <ZoomWatcher onZoom={setZoom} />
      <LayersControl position="topright">
        {CARTO_KEY && (
          <LayersControl.BaseLayer checked name="Hartă rutieră (CARTO Voyager)">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
              url={`https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(CARTO_KEY)}`}
              maxZoom={20}
            />
          </LayersControl.BaseLayer>
        )}
        <LayersControl.BaseLayer
          checked={!CARTO_KEY}
          name="Hartă deschisă (Esri)"
        >
          <LayerGroup>
            <TileLayer
              attribution="Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap contributors"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"
              maxNativeZoom={16}
              maxZoom={19}
            />
            <TileLayer
              url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
              maxNativeZoom={16}
              maxZoom={19}
            />
          </LayerGroup>
        </LayersControl.BaseLayer>
        <LayersControl.BaseLayer name="Hartă (OpenStreetMap)">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
        </LayersControl.BaseLayer>
        <LayersControl.BaseLayer name="Satelit (Esri)">
          <TileLayer
            attribution="Tiles &copy; Esri"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
          />
        </LayersControl.BaseLayer>

        <LayersControl.Overlay checked name="Comunități">
          <LayerGroup>
            <PointClusterLayer
              points={communityPoints}
              enabled={props.clusterPoints !== false}
              color={COLORS.validat}
              radius={8}
              pointColor={(p) =>
                p.id === selectedId ? COLORS.selected : COLORS[p.status]
              }
              label={(p) => p.name}
              informationLabel={props.showLabels ? (p) => informationLabel([p]) : undefined}
              onSelect={(p) => onSelect.current(p.id)}
              popup={(p) => (
                <div
                  dangerouslySetInnerHTML={{
                    __html: communityPopup(p, entrepreneurCount.get(p.id) ?? 0),
                  }}
                />
              )}
            />
            <CommunityGeoJSON
              data={communityFC}
              recordsById={byId}
              informationLabel={props.showLabels ? informationLabel : undefined}
              pmIgnore
              attribution='Contururi: <a href="https://www.geoboundaries.org/">geoBoundaries</a> · Localizări: <a href="https://www.geonames.org/">GeoNames CC BY 4.0</a>'
              // Restyled in place when the selection changes, without rebuilding every outline.
              style={communityStyle}
              pointToLayer={(f, latlng) => {
                const c = byId.get(f.properties?.ids?.[0]);
                const sel = c?.id === selectedId;
                return L.circleMarker(latlng, {
                  radius: sel ? 11 : 8,
                  weight: 2,
                  color: "#fff",
                  fillColor: sel
                    ? COLORS.selected
                    : COLORS[c?.status ?? "validat"],
                  fillOpacity: 0.9,
                });
              }}
              onEachFeature={(f, layer) => {
                const records = (f.properties?.ids ?? [])
                  .map((id: string) => byId.get(id))
                  .filter(Boolean) as Community[];
                const c = records[0];
                if (!c) return;
                const label = c.boundary?.name ?? c.name;
                layer.bindTooltip(() => communityTooltip(records, entrepreneurCountRef.current), {
                  sticky: true,
                  direction: "top",
                  offset: [0, -12],
                  opacity: 1,
                  className: "community-tooltip",
                });
                // Highlight the outline under the cursor; the selected one keeps its own style.
                if (layer instanceof L.Path) {
                  const selected = () =>
                    records.some((r) => r.id === selectedRef.current);
                  layer.on("mouseover", () => {
                    if (!selected())
                      layer.setStyle({
                        weight: 3 * Math.max(styleRef.current(f).weight / 1.5, 0.7),
                        fillOpacity: String(layer.options.fillColor).startsWith("url(") ? 0.9 : 0.3,
                      });
                  });
                  layer.on("mouseout", () => layer.setStyle(styleRef.current(f)));
                }
                if (records.length === 1) {
                  layer.bindPopup(() =>
                    communityPopup(c, entrepreneurCountRef.current.get(c.id) ?? 0),
                  );
                  layer.on("click", () => onSelect.current(c.id));
                } else {
                  const content = document.createElement("div");
                  content.className = "boundary-popup";
                  content.innerHTML = `<strong>${esc(label)}</strong>${c.boundary ? `<div>${esc(BOUNDARY_SCOPE_LABELS[c.boundary.scope])} · sursă ${esc(c.boundary.year)}</div><p>Nu reprezintă granița comunităților Roma.</p>` : ""}<p>Contur administrativ comun · ${records.length} înregistrări. Selectează o localitate pentru toate datele.</p><div class="boundary-choices">${records.map((r) => `<button type="button" data-community-id="${esc(r.id)}">${esc(r.name)}<span>${esc(STATUS_LABELS[r.status])}${r.extra?._sourceRow ? ` · rând ${esc(r.extra._sourceRow)}` : ""}</span></button>`).join("")}</div>`;
                  content.addEventListener("click", (event) => {
                    const button = (
                      event.target as HTMLElement
                    ).closest<HTMLButtonElement>("button[data-community-id]");
                    if (button?.dataset.communityId) {
                      event.stopPropagation();
                      onSelect.current(button.dataset.communityId);
                    }
                  });
                  layer.bindPopup(content, { maxWidth: 340 });
                }
              }}
            />
          </LayerGroup>
        </LayersControl.Overlay>

        <LayersControl.Overlay checked name="Antreprenori">
          <LayerGroup>
            <PointClusterLayer
              points={businessPoints}
              enabled={props.clusterPoints !== false}
              color={COLORS.entrepreneur}
              radius={6}
              pin
              label={(e) => e.business ?? e.name}
              photoSrc={(e) => e.photoUpdatedAt
                ? `/api/entrepreneur-photo?id=${encodeURIComponent(e.id)}&v=${encodeURIComponent(e.photoUpdatedAt)}`
                : undefined}
              popup={(e) => (
                <div className="pop">
                  {e.photoUpdatedAt && (
                    /* The popup is mounted only on demand. */
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="entrepreneur-popup-photo" alt={`Fotografie: ${e.name}`}
                      referrerPolicy="no-referrer"
                      src={`/api/entrepreneur-photo?id=${encodeURIComponent(e.id)}&v=${encodeURIComponent(e.photoUpdatedAt)}`}
                      onError={(event) => { event.currentTarget.hidden = true; }} />
                  )}
                  <strong>{e.name}</strong>
                  {e.business && <div>{e.business}</div>}
                  {e.sector && <div>Domeniu: {e.sector}</div>}
                  {e.address && <div>{e.address}</div>}
                  {e.approx && <div className="muted">Poziție orientativă, nu adresă exactă</div>}
                  <div>
                    {[e.locality, e.county, e.country]
                      .filter(Boolean)
                      .join(", ")}
                  </div>
                  {e.phone && <div>Tel: {e.phone}</div>}
                  {e.email && <div>{e.email}</div>}
                  <div className="muted">
                    Comunitate: {communityName(e.communityId) ?? "—"}
                  </div>
                  {e.extra &&
                    Object.entries(e.extra)
                      .slice(0, 8)
                      .map(([k, v]) => (
                        <div key={k} className="muted">
                          {k}: {v}
                        </div>
                      ))}
                </div>
              )}
            />
          </LayerGroup>
        </LayersControl.Overlay>

        <LayersControl.Overlay checked name="Clienți parteneri">
          <LayerGroup>
            <PointClusterLayer
              points={clientPoints}
              enabled={props.clusterPoints !== false}
              color={COLORS.client}
              radius={4}
              label={(c) => c.name}
              popup={(c) => (
                <div className="pop">
                  <strong>{c.name}</strong>
                  <div>Partener: {c.partner}</div>
                  {c.amount !== undefined && (
                    <div>Sumă: {c.amount.toLocaleString("ro-RO")}</div>
                  )}
                  {c.year && <div>An: {c.year}</div>}
                  <div>
                    {[c.locality, c.county, c.country]
                      .filter(Boolean)
                      .join(", ")}
                  </div>
                </div>
              )}
            />
          </LayerGroup>
        </LayersControl.Overlay>

        {overlap && (
          <LayersControl.Overlay checked name="Suprapunere (pe zone)">
            <LayerGroup>
              {overlap
                .filter(
                  (r) =>
                    validLatLng(r.lat, r.lng) &&
                    (r.clients > 0 || r.communities > 0),
                )
                .map((r) => {
                  const both = r.clients > 0 && r.communities > 0;
                  const color = both
                    ? COLORS.both
                    : r.clients > 0
                      ? COLORS.clientsOnly
                      : COLORS.communitiesOnly;
                  return (
                    <CircleMarker
                      key={r.key}
                      center={[r.lat!, r.lng!]}
                      radius={8 + 22 * Math.sqrt(r.clients / maxClients)}
                      pathOptions={{
                        color,
                        weight: 2,
                        fillColor: color,
                        fillOpacity: 0.3,
                      }}
                    >
                      <Tooltip>
                        {r.label}: {r.communities} comunități · {r.clients}{" "}
                        clienți
                      </Tooltip>
                    </CircleMarker>
                  );
                })}
            </LayerGroup>
          </LayersControl.Overlay>
        )}
      </LayersControl>

      {props.editRequest && props.onGeometryChange && (
        <GeometryEditLayer
          request={props.editRequest}
          onChange={props.onGeometryChange}
        />
      )}
      {props.previewGeometry && (
        <GeoJSON
          key={JSON.stringify(props.previewGeometry)}
          data={
            {
              type: "Feature",
              properties: {},
              geometry: props.previewGeometry,
            } as Feature
          }
          style={{
            color: "#755ca8",
            weight: 3,
            dashArray: "6 4",
            fillOpacity: 0.12,
          }}
        />
      )}
      {props.canDraw && !props.editRequest && (
        <DrawControl
          onCreate={props.onCreateShape}
          request={props.drawRequest}
          proposalMode={props.proposalMode}
        />
      )}
      <EntrepreneurPlacement id={props.placementId} onPlace={props.onPlaceEntrepreneur} />
      <DataExtent communities={db.communities} loading={props.loading} focus={props.focus} />
      <FocusControl focus={props.focus} />
    </MapContainer>
  );
}

export default memo(MapView);
