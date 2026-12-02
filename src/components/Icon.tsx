import type { CSSProperties } from "react";

export type IconName =
  | "map"
  | "people"
  | "briefcase"
  | "overlap"
  | "hatch"
  | "data"
  | "upload"
  | "fit"
  | "search"
  | "point"
  | "line"
  | "polygon"
  | "rectangle"
  | "arrow"
  | "plus"
  | "menu"
  | "close"
  | "chevron"
  | "filter"
  | "spark"
  | "shield"
  | "external"
  | "tag"
  | "mail"
  | "check"
  | "phone"
  | "camera"
  | "edit"
  | "download"
  | "refresh"
  | "trash";

const paths: Record<IconName, string> = {
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12M6 18 18 6",
  plus: "M12 5v14M5 12h14",
  map: "m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  briefcase: "M9 7V4h6v3M3 7h18v14H3V7Zm0 6a25 25 0 0 0 18 0m-9-2v4",
  overlap: "M15 9a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm6 6a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
  hatch: "M4 4h16v16H4V4Zm0 8 8-8m-8 16L20 4m-4 16 4-4",
  data: "M20 5c0 1.66-3.58 3-8 3S4 6.66 4 5s3.58-3 8-3 8 1.34 8 3Zm0 0v14c0 1.66-3.58 3-8 3s-8-1.34-8-3V5m0 7c0 1.66 3.58 3 8 3s8-1.34 8-3",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6",
  fit: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 12h8m-4-4v8",
  search: "m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  point: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  line: "m4 19 6-9 10-5M2 17h4v4H2v-4Zm6-9h4v4H8V8Zm10-5h4v4h-4V3Z",
  polygon: "m4 8 9-5 8 9-7 9L3 17 4 8Z",
  rectangle: "M3 5h18v14H3V5Z",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  chevron: "m6 9 6 6 6-6",
  filter: "M4 6h16M7 12h10m-6 6h2",
  spark: "M3 3v18h18M7 14l4-4 4 3 5-6",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z",
  external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  tag: "M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82ZM7 7h.01",
  mail: "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm18 2-10 6L2 7",
  check: "M20 6 9 17l-5-5",
  phone: "M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92Z",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2v11ZM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  edit: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z",
  download: "M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4",
  refresh: "M21 12a9 9 0 0 0-15.5-6.36L3 8m0-5v5h5M3 12a9 9 0 0 0 15.5 6.36L21 16m0 5v-5h-5",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14ZM10 11v6M14 11v6",
};

export function BrandLogo({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="11"
        cy="12"
        r="7.25"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M11 4.75A7.25 7.25 0 0 1 18.25 12"
        stroke="#2563eb"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="11" cy="12" r="2.4" fill="#2563eb" />
      <circle cx="18.5" cy="6.5" r="2" fill="currentColor" />
    </svg>
  );
}

export default function Icon({ name, size = 20, style }: { name: IconName; size?: number; style?: CSSProperties }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}><path d={paths[name]} /></svg>;
}
