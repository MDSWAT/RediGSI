"use client";
import type { GeocodingMetadata } from "@/lib/geocoding";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import type { Geometry } from "geojson";
import { useStore } from "@/lib/useStore";
import type { CollectionName, Community, CommunityStatus, Entrepreneur } from "@/lib/types";
import {
  KIND_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
} from "@/lib/types";
import { assignCommunity, boundsOf, communityAt, norm, normCountry, normSiruta, validLatLng } from "@/lib/geo";
import { computeOverlap, type OverlapLevel } from "@/lib/overlap";
import { exportCSV, exportXLSX, overlapRows } from "@/lib/export";
import type { DrawShape, Focus } from "./MapView";
import WorkspaceFilterPanel from "./WorkspaceFilterPanel";
import { filterWorkspace, type WorkspaceFilters } from "@/lib/workspaceFilters";
import type { GeometryEditRequest } from "./GeometryEditLayer";
import CommunityDetails from "./CommunityDetails";
import { BOUNDARY_SCOPE_LABELS, groupBoundaryRecords } from "@/lib/boundaries";
import Icon, { BrandLogo, type IconName } from "./Icon";
import type { ImportedCountrySummary } from "@/lib/countrySummary";
import {
  PUBLIC_ACCESS,
  ROLE_LABELS,
  canEdit,
  canExport,
  isAdmin,
  visibleModules,
  type AccessProfile,
  type WorkspaceModule,
} from "@/lib/access";
import { createClient } from "@/utils/supabase/client";
import type { ProposalFields } from "./ProposalDialog";
import type { ManualTarget } from "./ManualEntryDialog";

const PublicationDialog = dynamic(() => import("./PublicationDialog"));
const CoordinateDialog = dynamic(() => import("./CoordinateDialog"));
const CommunityForm = dynamic(() => import("./CommunityForm"));
const ImportDialog = dynamic(() => import("./ImportDialog"));
const CountrySummaryView = dynamic(() => import("./CountrySummaryView"));
const AuthDialog = dynamic(() => import("./AuthDialog"));
const ProposalDialog = dynamic(() => import("./ProposalDialog"));
const AnalyticsWorkspace = dynamic(() => import("./AnalyticsWorkspace"));
const DataWorkspace = dynamic(() => import("./DataWorkspace"));
const AdministrationWorkspace = dynamic(() => import("./AdministrationWorkspace"));
const ManualEntryDialog = dynamic(() => import("./ManualEntryDialog"));
const EntrepreneurEditor = dynamic(() => import("./EntrepreneurEditor"));
const EntrepreneurDetailsForm = dynamic(() => import("./EntrepreneurDetailsForm"));

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="map loading">Se încarcă harta…</div>,
});

type Tab =
  | "dashboard"
  | "administration"
  | "communities"
  | "entrepreneurs"
  | "clients"
  | "overlap"
  | "data"
  | "summary";
const MODULES: {
  id: WorkspaceModule;
  label: string;
  icon: IconName;
  tab: Tab;
}[] = [
  { id: "map", label: "Hartă", icon: "map", tab: "communities" },
  { id: "analytics", label: "Analiză", icon: "spark", tab: "dashboard" },
  { id: "data", label: "Date", icon: "data", tab: "data" },
  {
    id: "administration",
    label: "Administrare",
    icon: "shield",
    tab: "administration",
  },
];
const TABS: {
  id: Tab;
  label: string;
  short: string;
  icon: IconName;
  description: string;
}[] = [
  {
    id: "dashboard",
    label: "Analiză teritorială",
    short: "Analiză",
    icon: "overlap",
    description: "Indicatori calculați pentru teritoriile accesibile.",
  },
  {
    id: "administration",
    label: "Administrare",
    short: "Administrare",
    icon: "people",
    description: "Utilizatori, propuneri și istoric.",
  },
  {
    id: "communities",
    label: "Comunități",
    short: "Comunități",
    icon: "map",
    description: "Explorează și completează harta comunităților.",
  },
  {
    id: "summary",
    label: "Sumar REDI",
    short: "Sumar",
    icon: "data",
    description: "Cifrele pe țări, definițiile și observațiile din sursă.",
  },
  {
    id: "entrepreneurs",
    label: "Antreprenori",
    short: "Antreprenori",
    icon: "briefcase",
    description: "Conectează antreprenorii cu comunitățile lor.",
  },
  {
    id: "clients",
    label: "Clienți parteneri",
    short: "Parteneri",
    icon: "people",
    description: "Gestionează portofoliile partenerilor.",
  },
  {
    id: "overlap",
    label: "Suprapunere",
    short: "Analiză",
    icon: "overlap",
    description: "Compară acoperirea comunităților și a partenerilor.",
  },
  {
    id: "data",
    label: "Import / Export",
    short: "Date",
    icon: "data",
    description: "Adaugă, exportă și organizează datele hărții.",
  },
];
const LIST_LIMIT = 300;
let seq = 0;
const nextNonce = () => ++seq;

async function fetchSummaries(): Promise<ImportedCountrySummary[]> {
  const response = await fetch("/api/summaries");
  if (!response.ok)
    throw new Error("Sumarele nu au putut fi încărcate. Reîncercați.");
  return response.json();
}

export default function App({
  initialTab = "communities",
}: {
  initialTab?: "communities" | "summary";
}) {
  const [access, setAccess] = useState<AccessProfile>(PUBLIC_ACCESS);
  const [accessError, setAccessError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [module, setModule] = useState<WorkspaceModule>(
    initialTab === "summary" ? "analytics" : "map",
  );
  const [proposalOpen, setProposalOpen] = useState(false);
  const [proposalDraft, setProposalDraft] = useState<ProposalFields>();
  const [proposalGeometry, setProposalGeometry] = useState<Geometry>();
  const [submissionDrawing, setSubmissionDrawing] = useState(false);
  const [clusterPoints, setClusterPoints] = useState(true);
  const [hatched, setHatched] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [geometryEditRequest, setGeometryEditRequest] =
    useState<GeometryEditRequest>();
  const [editedGeometry, setEditedGeometry] = useState<Geometry>();
  const [geometryBusy, setGeometryBusy] = useState(false);
  const [geometryError, setGeometryError] = useState("");
  const [publicationTarget, setPublicationTarget] = useState<Community>();
  const [coordinateTarget, setCoordinateTarget] = useState<Community>();
  const [previewGeometry, setPreviewGeometry] = useState<Geometry>();
  const [entrepreneurTarget, setEntrepreneurTarget] = useState<Entrepreneur>();
  const [entrepreneurDetailsTarget, setEntrepreneurDetailsTarget] = useState<Entrepreneur>();
  const [placingEntrepreneur, setPlacingEntrepreneur] = useState<string>();
  const [placementBusy, setPlacementBusy] = useState(false);
  const [placementError, setPlacementError] = useState("");
  useEffect(() => {
    let alive = true;
    fetch("/api/session")
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error);
        if (alive) setAccess(body);
      })
      .catch((e: Error) => {
        if (alive) setAccessError(e.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  const store = useStore();
  const { db } = store;
  const refreshWorkspace = async () => {
    try {
      const r = await fetch("/api/session");
      const profile = await r.json();
      if (!r.ok) throw new Error(profile.error);
      setAccess(profile);
      setAccessError("");
      if (!visibleModules(profile).includes(module)) {
        setModule("map");
        setTab("communities");
      }
    } catch (e) {
      setAccess(PUBLIC_ACCESS);
      setAccessError((e as Error).message);
      setModule("map");
      setTab("communities");
    }
    await store.reload();
  };

  const [tab, setTab] = useState<Tab>(initialTab);
  const [panelOpen, setPanelOpen] = useState(false);
  useEffect(() => {
    if (!panelOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        setPanelOpen(false);
        document.getElementById("panel-toggle")?.focus();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [panelOpen]);
  const [summaries, setSummaries] = useState<ImportedCountrySummary[]>([]);
  const [summaryId, setSummaryId] = useState<string>();
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summariesLoading, setSummariesLoading] = useState(true);
  const reloadSummaries = useCallback(async () => {
    setSummariesLoading(true);
    try {
      setSummaries(await fetchSummaries());
      setSummaryError(null);
    } catch (error) {
      setSummaryError((error as Error).message);
    } finally {
      setSummariesLoading(false);
    }
  }, []);
  useEffect(() => {
    if (tab !== "summary") return;
    let alive = true;
    fetchSummaries()
      .then((reports) => {
        if (alive) {
          setSummaries(reports);
          setSummaryError(null);
        }
      })
      .catch((error: Error) => {
        if (alive) setSummaryError(error.message);
      })
      .finally(() => {
        if (alive) setSummariesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab]);
  const selectedSummary =
    summaries.find((report) => report.id === summaryId) ?? summaries.at(-1);
  const [selectedId, setSelectedId] = useState<string>();
  const [selectedEntrepreneurId, setSelectedEntrepreneurId] = useState<string>();
  const [selectedPartner, setSelectedPartner] = useState<string>();
  const [partnerQuery, setPartnerQuery] = useState("");
  const [focus, setFocus] = useState<Focus>();
  const [drawRequest, setDrawRequest] = useState<{
    shape: DrawShape;
    nonce: number;
  }>();
  const [draft, setDraft] = useState<Geometry | null>(null);
  const [editing, setEditing] = useState<Community | null>(null);
  const [importTarget, setImportTarget] = useState<CollectionName | null>(null);
  const [manualTarget, setManualTarget] = useState<ManualTarget | null>(null);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | CommunityStatus>("");
  const [countryFilter, setCountry] = useState("");
  const [countyFilter, setCounty] = useState("");
  const [municipalityFilter, setMunicipality] = useState("");
  const [sectorFilter, setSector] = useState("");
  const [yearFilter, setYear] = useState("");
  const setCountryFilter = (country: string) => {
    setCountry(country);
    setCounty("");
    setMunicipality("");
  };
  const [unlocatedOnly, setUnlocatedOnly] = useState(false);
  const [healthOnly, setHealthOnly] = useState(false);
  const [level, setLevel] = useState<OverlapLevel>("locality");
  const [partner, setPartner] = useState("");
  const sharedFilters = useMemo<WorkspaceFilters>(
    () => ({
      country: countryFilter,
      county: countyFilter,
      municipality: municipalityFilter,
      sector: sectorFilter,
      partner,
      year: yearFilter,
    }),
    [
      countryFilter,
      countyFilter,
      municipalityFilter,
      sectorFilter,
      partner,
      yearFilter,
    ],
  );
  const updateSharedFilters = useCallback((f: WorkspaceFilters) => {
    setCountry(f.country);
    setCounty(f.county);
    setMunicipality(f.municipality);
    setSector(f.sector);
    setPartner(f.partner);
    setYear(f.year);
  }, []);
  const filteredDB = useMemo(
    () => filterWorkspace(db, sharedFilters),
    [db, sharedFilters],
  );
  const [msg, setMsg] = useState<string | null>(null);

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 4000);
  };
  const focusGeom = (g: Geometry | null, approximate = false) => {
    if (g)
      setFocus({
        bounds: boundsOf(g),
        zoom: approximate ? 12 : 17,
        nonce: nextNonce(),
      });
  };
  const focusPoint = (lat: number, lng: number) =>
    setFocus({ lat, lng, zoom: 16, nonce: nextNonce() });
  const draw = (shape: DrawShape) => {
    setPlacingEntrepreneur(undefined);
    setDrawRequest({ shape, nonce: nextNonce() });
    setPanelOpen(false);
  };

  useEffect(() => {
    if (!submissionDrawing) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSubmissionDrawing(false);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [submissionDrawing]);
  const leaveGeometryEditor = () => {
    if (
      geometryEditRequest &&
      editedGeometry &&
      !confirm("Renunțați la modificările geometriei care nu au fost salvate?")
    )
      return false;
    setGeometryEditRequest(undefined);
    setEditedGeometry(undefined);
    setGeometryError("");
    return true;
  };
  useEffect(() => {
    if (!editedGeometry) return;
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [editedGeometry]);
  const persistGeometry = async (
    id: string,
    geometry: Geometry,
    expectedGeometry: Geometry | null,
    geocoding?: GeocodingMetadata,
  ) => {
    const r = await fetch("/api/geometry", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, geometry, expectedGeometry, geocoding }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error ?? "Poziția nu a fost salvată.");
    await store.reload();
  };
  const saveEditedGeometry = async () => {
    if (!geometryEditRequest || !editedGeometry) return;
    setGeometryBusy(true);
    setGeometryError("");
    try {
      await persistGeometry(
        geometryEditRequest.id,
        editedGeometry,
        geometryEditRequest.geometry,
      );
      setGeometryEditRequest(undefined);
      setEditedGeometry(undefined);
      flash(
        "Geometrie actualizată. Versiunea anterioară este păstrată în istoric.",
      );
    } catch (e) {
      setGeometryError((e as Error).message);
    } finally {
      setGeometryBusy(false);
    }
  };
  const communityById = useMemo(
    () => new Map(db.communities.map((c) => [c.id, c])),
    [db.communities],
  );
  const partners = useMemo(() => {
    const m = new Map<string, { n: number; located: number; amount: number; currencies: Set<string>; missingCurrency: boolean }>();
    filteredDB.clients.forEach((c) => {
      const p = m.get(c.partner) ?? { n: 0, located: 0, amount: 0, currencies: new Set<string>(), missingCurrency: false };
      p.n++;
      if (validLatLng(c.lat, c.lng)) p.located++;
      if (c.amount != null) {
        p.amount += c.amount;
        if (c.currency) p.currencies.add(c.currency);
        else p.missingCurrency = true;
      }
      m.set(c.partner, p);
    });
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [filteredDB.clients]);

  const overlap = useMemo(
    () =>
      tab === "overlap"
        ? computeOverlap(filteredDB, level, partner || undefined)
        : undefined,
    [filteredDB, level, partner, tab],
  );

  const nq = norm(useDeferredValue(q));
  const communities = useMemo(
    () => {
      if (!statusFilter && !countryFilter && !unlocatedOnly && !healthOnly && !nq)
        return filteredDB.communities;
      return filteredDB.communities.filter(
        (c) =>
          (!statusFilter || c.status === statusFilter) &&
          (!countryFilter || c.country === countryFilter) &&
          (!unlocatedOnly ||
            !c.geometry ||
            (c.boundary && !c.boundary.referencePoint)) &&
          (!healthOnly ||
            c.extra?.["campanie REDI health"]?.toLowerCase() === "da") &&
          (!nq ||
            norm([c.name, c.locality, c.county, c.siruta].join(" ")).includes(
              nq,
            )),
      );
    },
    [
      filteredDB.communities,
      statusFilter,
      countryFilter,
      unlocatedOnly,
      healthOnly,
      nq,
    ],
  );
  const entrepreneurs = useMemo(
    () => !nq ? filteredDB.entrepreneurs :
      filteredDB.entrepreneurs.filter(
        (e) =>
          !nq ||
          norm(
            [e.name, e.business, e.sector, e.locality, e.county].join(" "),
          ).includes(nq),
      ),
    [filteredDB.entrepreneurs, nq],
  );
  const mapDB = useMemo(
    () => tab === "communities" ? { ...filteredDB, communities }
      : tab === "entrepreneurs" ? { ...filteredDB, entrepreneurs } : filteredDB,
    [tab, filteredDB, communities, entrepreneurs],
  );
  const totalShapeCount = useMemo(() => groupBoundaryRecords(db.communities).length, [db.communities]);
  const shapeCount = useMemo(
    () => communities === db.communities ? totalShapeCount : groupBoundaryRecords(communities).length,
    [communities, db.communities, totalShapeCount],
  );
  const entrepreneurCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of db.entrepreneurs) {
      if (e.communityId) counts.set(e.communityId, (counts.get(e.communityId) ?? 0) + 1);
    }
    return counts;
  }, [db.entrepreneurs]);
  // Bound the sidebar DOM while retaining access to every result and map selection.
  const [communityPage, setCommunityPage] = useState(0);
  const pageSize = 50;
  const selectedIndex = communities.findIndex((c) => c.id === selectedId);
  const [previousCommunities, setPreviousCommunities] = useState(communities);
  const [previousSelection, setPreviousSelection] = useState(selectedId);
  if (previousCommunities !== communities || previousSelection !== selectedId) {
    setPreviousCommunities(communities);
    setPreviousSelection(selectedId);
    setCommunityPage(selectedIndex < 0 ? 0 : Math.floor(selectedIndex / pageSize));
  }
  const visibleCommunities = communities.slice(communityPage * pageSize, (communityPage + 1) * pageSize);

  const onCreateShape = useCallback(
    (g: Geometry) => {
      setDrawRequest(undefined);
      if (submissionDrawing) {
        setProposalGeometry(g);
        setProposalOpen(true);
        setSubmissionDrawing(false);
      } else if (canEdit(access)) setDraft(g);
    },
    [access, submissionDrawing],
  );
  const onSelectCommunity = useCallback((id: string) => {
    setSelectedId(id);
    setModule("map");
    setTab("communities");
    setPanelOpen(true);
  }, []);
  useEffect(() => {
    if (!selectedId || tab !== "communities") return;
    document
      .querySelector(".list li.selected")
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedId, tab, communityPage]);

  const saveCommunity = async (c: Omit<Community, "id">) => {
    if (editing) {
      const patch: { id: string } & Record<string, string | number | null> = { id: editing.id };
      for (const key of ["name", "classification", "kind", "status", "siruta", "locality", "municipality", "region", "county", "country", "notes"] as const) {
        const value = c[key] ?? "";
        const previous = key === "country" ? normCountry(editing.country)
          : key === "siruta" ? normSiruta(editing.siruta) ?? ""
          : editing[key] ?? "";
        if (value !== previous) patch[key] = key === "municipality" && !value ? null : value;
      }
      if ((c.population ?? null) !== (editing.population ?? null))
        patch.population = c.population ?? null;
      if (Object.keys(patch).length > 1) await store.update("communities", [patch]);
      setEditing(null);
      flash("Comunitate actualizată.");
    } else {
      const [created] = await store.add("communities", [c]);
      setDraft(null);
      setSelectedId(created.id);
      // Link already-imported entrepreneurs that fall inside the new shape.
      const all = [...db.communities, created as Community];
      const relink = db.entrepreneurs
        .filter((e) => !e.communityId)
        .map((e) => ({ id: e.id, communityId: assignCommunity(e, all) }))
        .filter((e) => e.communityId);
      if (relink.length) await store.update("entrepreneurs", relink);
      flash(
        `Comunitate adăugată${relink.length ? ` · ${relink.length} antreprenori legați` : ""}.`,
      );
    }
  };

  const relinkAll = async () => {
    const changes = db.entrepreneurs
      .filter((e) => !e.communityLinkManual)
      .map((e) => ({
        id: e.id,
        communityId: assignCommunity(e, db.communities) ?? "",
      }))
      .filter(
        (u) =>
          u.communityId !==
          (db.entrepreneurs.find((e) => e.id === u.id)?.communityId ?? ""),
      );
    await store.update("entrepreneurs", changes);
    flash(`${changes.length} legături actualizate.`);
  };

  const placeEntrepreneur = async (id: string, lat: number, lng: number, community?: Community) => {
    if (!canEdit(access) || placementBusy) throw new Error("Plasarea nu este disponibilă.");
    const entrepreneur = db.entrepreneurs.find((e) => e.id === id);
    if (!entrepreneur || !validLatLng(lat, lng)) {
      throw new Error("Poziția sau antreprenorul nu este valid.");
    }
    setPlacementBusy(true);
    setPlacementError("");
    try {
      await store.update("entrepreneurs", [{
        id, lat, lng, approx: !!community,
        communityId: community?.id ?? communityAt(lat, lng, db.communities)?.id ?? "",
        communityLinkManual: !!community,
        ...(community ? {
          country: community.country, region: community.region ?? "", county: community.county ?? "",
          locality: community.locality ?? "", municipality: community.locality ?? "", siruta: community.siruta ?? "",
        } : {}),
      }]);
      setPlacingEntrepreneur(undefined);
      setEntrepreneurTarget(undefined);
      focusPoint(lat, lng);
      flash(community ? "Antreprenor plasat orientativ în comunitate." : "Poziția antreprenorului a fost salvată.");
    } finally {
      setPlacementBusy(false);
    }
  };
  const startEntrepreneurPlacement = (id: string) => {
    setDrawRequest(undefined);
    setPlacingEntrepreneur(id);
    setPlacementError("");
  };
  useEffect(() => {
    if (!placingEntrepreneur) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !placementBusy) setPlacingEntrepreneur(undefined);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [placingEntrepreneur, placementBusy]);

  const removeCommunity = async (c: Community): Promise<boolean> => {
    if (
      !confirm(
        `Ștergeți comunitatea „${c.name}”? Poate fi restaurată din Administrare.`,
      )
    )
      return false;
    await store.remove("communities", [c.id]);
    const orphans = db.entrepreneurs
      .filter((e) => e.communityId === c.id)
      .map((e) => ({ id: e.id, communityId: "", communityLinkManual: false }));
    if (orphans.length) await store.update("entrepreneurs", orphans);
    if (selectedId === c.id) setSelectedId(undefined);
    if (editing?.id === c.id) setEditing(null);
    flash("Comunitate ștearsă.");
    return true;
  };

  const removeEntrepreneur = async (e: Entrepreneur): Promise<boolean> => {
    if (
      !confirm(
        `Ștergeți antreprenorul „${e.name}”? Poate fi restaurat din Administrare.`,
      )
    )
      return false;
    await store.remove("entrepreneurs", [e.id]);
    if (selectedEntrepreneurId === e.id) setSelectedEntrepreneurId(undefined);
    if (placingEntrepreneur === e.id) setPlacingEntrepreneur(undefined);
    if (entrepreneurTarget?.id === e.id) setEntrepreneurTarget(undefined);
    if (entrepreneurDetailsTarget?.id === e.id) setEntrepreneurDetailsTarget(undefined);
    flash("Antreprenor șters.");
    return true;
  };

  const fitAll = () => {
    const pts: [number, number][] = [];
    (tab === "communities" ? communities : filteredDB.communities).forEach(
      (c) => {
        if (!c.geometry) return;
        const [[s, w], [n, e]] = boundsOf(c.geometry);
        pts.push([s, w], [n, e]);
      },
    );
    [...filteredDB.entrepreneurs, ...filteredDB.clients].forEach(
      (e) => validLatLng(e.lat, e.lng) && pts.push([e.lat!, e.lng!]),
    );
    if (!pts.length) {
      setFocus({
        bounds: [
          [43.6, 20.2],
          [48.3, 29.8],
        ],
        nonce: nextNonce(),
      });
      return;
    }
    const lats = pts.map((p) => p[0]);
    const lngs = pts.map((p) => p[1]);
    setFocus({
      bounds: [
        [Math.min(...lats), Math.min(...lngs)],
        [Math.max(...lats), Math.max(...lngs)],
      ],
      nonce: nextNonce(),
    });
  };

  const countries = [...new Set(db.communities.map((c) => c.country))].sort();
  const currentTab = TABS.find((t) => t.id === tab)!;
  const manualDefault: ManualTarget =
    tab === "summary"
      ? "summary"
      : tab === "entrepreneurs"
        ? "entrepreneurs"
        : tab === "clients"
          ? "clients"
          : "communities";

  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeCommunityFilters =
    (statusFilter ? 1 : 0) +
    (healthOnly ? 1 : 0) +
    (unlocatedOnly ? 1 : 0) +
    Object.values(sharedFilters).filter(Boolean).length;
  const isFiltered = Boolean(q.trim() || activeCommunityFilters > 0);
  const mapDatasetTabs = TABS.filter(
    (t) =>
      ["communities", "entrepreneurs", "clients", "overlap"].includes(t.id) &&
      (access.role !== "public_viewer" || t.id === "communities"),
  );

  return (
    <div
      className={`app${["dashboard", "data", "administration"].includes(tab) ? " wide-mode" : ""}${tab === "summary" ? " summary-mode" : ""}${panelOpen ? " is-panel-open" : ""}`}
    >
      <nav
        id="workspace-navigation"
        className="navigation"
        aria-label="Navigare principală"
      >
        <Link
          className="rail-brand"
          href="/"
          aria-label="Roma Community Map — acasă"
        >
          <span className="brand-mark" aria-hidden="true">
            <BrandLogo size={22} />
          </span>
          <span className="rail-wordmark">RediGSI</span>
        </Link>
        <div className="nav-items">
          {MODULES.filter((m) => visibleModules(access).includes(m.id)).map(
            (m) => (
              <button
                key={m.id}
                className={module === m.id ? "active" : ""}
                aria-current={module === m.id ? "page" : undefined}
                onClick={() => {
                  if (!leaveGeometryEditor()) return;
                  setModule(m.id);
                  setTab(m.tab);
                  setPanelOpen(false);
                }}
                title={m.label}
              >
                <Icon name={m.icon} size={18} />
                <span className="nav-label">{m.label}</span>
                <span className="nav-compact" aria-hidden="true">
                  {m.label === "Administrare" ? "Admin" : m.label}
                </span>
              </button>
            ),
          )}
        </div>
        <div className="rail-signature">
          <span className="workspace-avatar">{access.userId ? "R" : "P"}</span>
          <div>
            <b title={access.email ?? "Acces public"}>
              {access.email ?? "Acces public"}
            </b>
            <span>{ROLE_LABELS[access.role]}</span>
          </div>
        </div>
      </nav>
      <header className="workspace-header">
        <button
          id="panel-toggle"
          className="panel-toggle"
          aria-label={panelOpen ? "Închide panoul" : "Deschide panoul"}
          aria-expanded={panelOpen}
          aria-controls="workspace-panel"
          onClick={() => setPanelOpen(!panelOpen)}
        >
          <Icon name={panelOpen ? "close" : "menu"} size={18} />
        </button>
        <div className="brand">
          <h1>{currentTab.label}</h1>
        </div>
        <div className="header-facts" aria-label="Acoperirea registrului">
          <span>
            <b>
              {store.loading || store.error
                ? "—"
                : db.communities.length.toLocaleString("ro-RO")}
            </b>{" "}
            comunități
          </span>
          <span className="facts-sep" aria-hidden="true">
            ·
          </span>
          <span>
            <b>
              {store.loading || store.error
                ? "—"
                : countries.length.toLocaleString("ro-RO")}
            </b>{" "}
            țări
          </span>
        </div>
        {canEdit(access) && (
          <button
            className="primary header-import"
            aria-label="Importă date"
            onClick={() => {
              setPanelOpen(false);
              setImportTarget(
                tab === "entrepreneurs"
                  ? "entrepreneurs"
                  : tab === "clients"
                    ? "clients"
                    : "communities",
              );
            }}
          >
            <Icon name="upload" size={15} />
            <span>Importă date</span>
          </button>
        )}
        <button
          className="header-auth"
          onClick={() => {
            if (access.userId) {
              void createClient()
                .auth.signOut()
                .then(() => window.location.reload());
            } else setAuthOpen(true);
          }}
        >
          {access.userId ? "Ieșire" : "Autentificare"}
        </button>
      </header>
      {panelOpen && !["dashboard", "data", "administration"].includes(tab) && (
        <button
          className="panel-backdrop"
          aria-label="Închide panoul de instrumente"
          onClick={() => setPanelOpen(false)}
        />
      )}

      <aside id="workspace-panel" aria-label={currentTab.label}>
        <div className="panel-heading">
          <div className="panel-heading-top">
            <h2>
              {currentTab.label}
              {!store.loading && !store.error && (
                tab === "communities" ? (
                  <span className="count">
                    {db.communities.length.toLocaleString("ro-RO")}
                  </span>
                ) : tab === "entrepreneurs" ? (
                  <span className="count">
                    {db.entrepreneurs.length.toLocaleString("ro-RO")}
                  </span>
                ) : tab === "clients" ? (
                  <span className="count">
                    {db.clients.length.toLocaleString("ro-RO")}
                  </span>
                ) : null
              )}
            </h2>
            {module === "map" && (
              <button
                className="proposal-action"
                onClick={() => {
                  setProposalDraft(undefined);
                  setProposalGeometry(undefined);
                  setProposalOpen(true);
                }}
              >
                <Icon name="plus" size={14} />
                <span>Propune</span>
              </button>
            )}
          </div>
          <button
            className="panel-close"
            aria-label="Închide instrumentele"
            onClick={() => setPanelOpen(false)}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="panel">
          {accessError && (
            <p className="error" role="alert">
              {accessError}
            </p>
          )}
          {module === "map" && mapDatasetTabs.length > 1 && (
            <div className="dataset-tabs" aria-label="Date pe hartă">
              {mapDatasetTabs.map((t) => (
                <button
                  key={t.id}
                  className={tab === t.id ? "active" : ""}
                  aria-pressed={tab === t.id}
                  onClick={() => {
                    if (leaveGeometryEditor()) setTab(t.id);
                  }}
                >
                  {t.short}
                </button>
              ))}
            </div>
          )}
          {canEdit(access) && (
            <button
              className="manual-action"
              onClick={() => setManualTarget(manualDefault)}
            >
              <Icon name="plus" size={15} />
              Adaugă manual
            </button>
          )}
          {store.error && (
            <div className="error" role="alert">
              <b>Datele nu sunt disponibile</b>
              <p>Registrul nu a putut fi încărcat.</p>
              <button onClick={() => void store.reload()}>Reîncearcă</button>
              <details>
                <summary>Detalii tehnice</summary>
                <p>{store.error}</p>
              </details>
            </div>
          )}
          {store.loading && <p className="muted">Se încarcă datele…</p>}

          {tab === "summary" && (
            <>
              {canEdit(access) && (
                <button
                  className="primary"
                  onClick={() => setImportTarget("communities")}
                >
                  <Icon name="upload" size={16} />
                  Importă sumar CSV
                </button>
              )}
              <p className="muted small">
                Selectează fișierul REDI cu tabelul pe țări. Sumarul este
                recunoscut automat.
              </p>
              {summariesLoading && (
                <p role="status" className="muted small">
                  Se încarcă sumarele…
                </p>
              )}
              {summaryError && (
                <div className="error">
                  <p>{summaryError}</p>
                  <button onClick={reloadSummaries}>Reîncearcă</button>
                </div>
              )}
              <h3>Fișiere importate</h3>
              {!summaries.length && !summariesLoading && !summaryError && (
                <p className="muted small">Niciun sumar importat încă.</p>
              )}
              <ul className="list">
                {summaries.map((report) => (
                  <li
                    key={report.id}
                    className={
                      report.id === selectedSummary?.id ? "selected" : ""
                    }
                  >
                    <button
                      className="record-select"
                      aria-pressed={report.id === selectedSummary?.id}
                      onClick={() => setSummaryId(report.id)}
                    >
                      <b>
                        {report.countries.length} țări ·{" "}
                        {report.totals.localities.toLocaleString("ro-RO")}{" "}
                        localități
                      </b>
                      <span className="small muted summary-filename">
                        {report.sourceName}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="card">
                <h3>Despre datele de pe hartă</h3>
                <p className="muted small">
                  Localitățile individuale pot fi adăugate pe hartă din foile
                  detaliate ale registrului, cu nume și coordonate sau coduri de
                  localitate. Sumarul păstrează doar totalurile pe țări.
                </p>
              </div>
            </>
          )}

          {tab === "communities" && (
            <>
              <div className="search-toolbar">
                <label className="sr-only" htmlFor="community-search">
                  Caută în registru
                </label>
                <div className="search-field">
                  <Icon name="search" size={16} />
                  <input
                    id="community-search"
                    aria-label="Caută comunități"
                    placeholder="Caută localitate, nume sau SIRUTA…"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className={`filter-toggle${filtersOpen || activeCommunityFilters > 0 ? " is-active" : ""}`}
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((v) => !v)}
                >
                  <Icon name="filter" size={15} />
                  <span>Filtre</span>
                  {activeCommunityFilters > 0 && (
                    <span className="filter-badge">{activeCommunityFilters}</span>
                  )}
                </button>
              </div>

              {filtersOpen && (
                <div className="filter-drawer">
                  <label>
                    Status REDI
                    <select
                      aria-label="Status REDI"
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(e.target.value as CommunityStatus | "")
                      }
                    >
                      <option value="">Toate statusurile</option>
                      {Object.entries(STATUS_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <WorkspaceFilterPanel
                    db={db}
                    filters={sharedFilters}
                    onChange={updateSharedFilters}
                    embedded
                  />
                  <div className="quick-checks">
                    <label className="check-filter">
                      <input
                        type="checkbox"
                        checked={healthOnly}
                        onChange={(e) => setHealthOnly(e.target.checked)}
                      />
                      <span>Campanie REDI health</span>
                    </label>
                    <label className="check-filter">
                      <input
                        type="checkbox"
                        checked={unlocatedOnly}
                        onChange={(e) => setUnlocatedOnly(e.target.checked)}
                      />
                      <span>Doar fără localizare</span>
                    </label>
                  </div>
                </div>
              )}

              {canEdit(access) && (
                <details className="draw-tools">
                  <summary>
                    <Icon name="polygon" size={15} />
                    <span>Desenează o comunitate</span>
                    <Icon name="plus" size={14} />
                  </summary>
                  <div className="draw-grid">
                    <button onClick={() => draw("CircleMarker")}>
                      <Icon name="point" size={16} />
                      <span>Punct</span>
                    </button>
                    <button onClick={() => draw("Line")}>
                      <Icon name="line" size={16} />
                      <span>Stradă</span>
                    </button>
                    <button onClick={() => draw("Polygon")}>
                      <Icon name="polygon" size={16} />
                      <span>Cartier</span>
                    </button>
                    <button onClick={() => draw("Rectangle")}>
                      <Icon name="rectangle" size={16} />
                      <span>Zonă</span>
                    </button>
                  </div>
                  <details className="drawing-help">
                    <summary>Cum desenez o comunitate?</summary>
                    <p>
                      Stradă: click pe fiecare punct, apoi pe ultimul pentru a
                      termina. Cartier: închideți poligonul pe primul punct.
                      Apăsați Esc pentru a anula desenarea.
                    </p>
                  </details>
                </details>
              )}
              {isFiltered && !!db.communities.length && (
                <p className="results-label">
                  <span>
                    <b>{communities.length.toLocaleString("ro-RO")}</b> rezultate
                  </span>
                  <span>
                    <b>{shapeCount.toLocaleString("ro-RO")}</b> zone
                  </span>
                </p>
              )}
              <ul className="list">
                {visibleCommunities.map((c) => {
                  const n = entrepreneurCounts.get(c.id) ?? 0;
                  const isSelected = c.id === selectedId;
                  return (
                    <li
                      key={c.id}
                      className={isSelected ? "selected" : ""}
                    >
                      <button
                        className="record-select"
                        aria-expanded={isSelected}
                        onClick={() => {
                          setSelectedId(c.id);
                          focusGeom(
                            c.geometry,
                            !!c.locationAccuracy && !c.boundary,
                          );
                        }}
                      >
                        <div className="li-main">
                          <b>{c.name}</b>
                          <span className={`badge ${c.status}`}>
                            {STATUS_LABELS[c.status]}
                          </span>
                        </div>
                        <div className="muted small record-meta">
                          {[c.locality, c.county, c.country]
                            .filter(Boolean)
                            .join(", ") || "—"}
                          {isSelected && (
                            <>
                              {" · "}
                              {c.boundary
                                ? BOUNDARY_SCOPE_LABELS[c.boundary.scope]
                                : KIND_LABELS[c.kind]}
                              {c.siruta ? ` · SIRUTA ${c.siruta}` : ""} ·{" "}
                              {SOURCE_LABELS[c.source]}
                            </>
                          )}
                          {n ? ` · ${n} antreprenori` : ""}
                        </div>
                      </button>
                      {c.id === selectedId && (
                        <CommunityDetails community={c} />
                      )}
                      {canEdit(access) && (
                        <div className="li-actions">
                          <button onClick={() => setEditing(c)}>
                            <Icon name="edit" size={13} />
                            <span>Editează detaliile</span>
                          </button>
                          {isAdmin(access) && (
                            <button
                              type="button"
                              className="danger"
                              onClick={() => void removeCommunity(c)}
                            >
                              <Icon name="trash" size={13} />
                              <span>Șterge</span>
                            </button>
                          )}
                        </div>
                      )}
                      {c.id === selectedId && canEdit(access) && (
                        <div
                          className="li-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {c.geometry && (
                            <button
                              disabled={geometryBusy}
                              onClick={() => {
                                if (!leaveGeometryEditor()) return;
                                setPlacingEntrepreneur(undefined);
                                setDrawRequest(undefined);
                                setGeometryEditRequest({
                                  id: c.id,
                                  geometry: c.geometry!,
                                  nonce: nextNonce(),
                                });
                                setPanelOpen(false);
                                focusGeom(c.geometry);
                              }}
                            >
                              Editează geometria
                            </button>
                          )}
                          {(!c.geometry || c.geometry.type === "Point") && (
                            <button onClick={() => setCoordinateTarget(c)}>
                              Corectează GPS
                            </button>
                          )}
                          <button
                            onClick={() =>
                              store.update("communities", [
                                {
                                  id: c.id,
                                  status:
                                    c.status === "validat"
                                      ? "propus"
                                      : "validat",
                                },
                              ])
                            }
                          >
                            {c.status === "validat"
                              ? "Marchează propusă"
                              : "Validează"}
                          </button>
                          {isAdmin(access) && (
                            <button onClick={() => setPublicationTarget(c)}>
                              Revizuiește publicarea
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {communities.length > pageSize && (
                <div className="pagination-bar" aria-label="Paginare comunități">
                  <button
                    disabled={communityPage === 0}
                    onClick={() => setCommunityPage((p) => p - 1)}
                  >
                    Înapoi
                  </button>
                  <span aria-live="polite">
                    {(communityPage * pageSize + 1).toLocaleString("ro-RO")}–
                    {Math.min(
                      (communityPage + 1) * pageSize,
                      communities.length,
                    ).toLocaleString("ro-RO")}{" "}
                    / {communities.length.toLocaleString("ro-RO")}
                  </span>
                  <button
                    disabled={
                      (communityPage + 1) * pageSize >= communities.length
                    }
                    onClick={() => setCommunityPage((p) => p + 1)}
                  >
                    Înainte
                  </button>
                </div>
              )}

              {!store.loading && !store.error && !db.communities.length && (
                <div className="empty">
                  <Icon name="map" size={36} />
                  <h3>
                    {canEdit(access)
                      ? "Harta începe cu o comunitate"
                      : "Nicio comunitate publicată"}
                  </h3>
                  <p>
                    {canEdit(access)
                      ? "Baza de date nu conține încă nicio comunitate. Importă un fișier sau marchează prima comunitate direct pe hartă."
                      : "Comunitățile apar după verificare și aprobarea informațiilor pentru public."}
                  </p>
                  {canEdit(access) ? (
                    <button
                      className="primary"
                      onClick={() => setImportTarget("communities")}
                    >
                      <Icon name="upload" size={16} />
                      Importă date
                    </button>
                  ) : (
                    <button onClick={() => setProposalOpen(true)}>
                      Trimite o propunere
                    </button>
                  )}
                  <span className="file-formats">
                    {canEdit(access)
                      ? "CSV, Excel sau GeoJSON"
                      : "Doar informațiile aprobate pentru public sunt vizibile fără autentificare."}
                  </span>
                </div>
              )}
              {!store.loading &&
                !!db.communities.length &&
                !communities.length && (
                  <div className="empty">
                    <Icon name="search" size={30} />
                    <h3>Nicio comunitate găsită</h3>
                    <p>Încearcă alt nume sau schimbă filtrul de status.</p>
                    <button
                      onClick={() => {
                        setQ("");
                        setStatusFilter("");
                        setCountryFilter("");
                        setUnlocatedOnly(false);
                        setHealthOnly(false);
                      }}
                    >
                      Resetează filtrele
                    </button>
                  </div>
                )}
            </>
          )}

          {tab !== "communities" && module === "map" && (
            <WorkspaceFilterPanel
              db={db}
              filters={sharedFilters}
              onChange={updateSharedFilters}
            />
          )}
          {tab === "entrepreneurs" && (
            <>
              {!store.loading && !store.error && db.entrepreneurs.length > 0 && (
                <div className="panel-kpi-strip" aria-label="Sumar antreprenori">
                  <div>
                    <b>{entrepreneurs.length.toLocaleString("ro-RO")}</b>
                    <span>Vizibili</span>
                  </div>
                  <div>
                    <b>{entrepreneurs.filter((e) => !!e.communityId).length.toLocaleString("ro-RO")}</b>
                    <span>În comunități</span>
                  </div>
                  <div>
                    <b>{entrepreneurs.filter((e) => validLatLng(e.lat, e.lng)).length.toLocaleString("ro-RO")}</b>
                    <span>Pe hartă</span>
                  </div>
                </div>
              )}
              {canEdit(access) && (
                <div className="panel-action-bar">
                  <button
                    className="primary"
                    onClick={() => setImportTarget("entrepreneurs")}
                  >
                    <Icon name="upload" size={14} />
                    <span>Importă antreprenori</span>
                  </button>
                  <button
                    onClick={relinkAll}
                    disabled={!db.entrepreneurs.length}
                    title="Recalculează legăturile automate cu comunitățile"
                  >
                    <Icon name="refresh" size={14} />
                    <span>Recalculează comunitățile</span>
                  </button>
                </div>
              )}
              <div className="search-field">
                <Icon name="search" size={15} />
                <input
                  aria-label="Caută antreprenori"
                  placeholder="Caută nume, firmă, domeniu sau localitate…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              {!store.loading && !entrepreneurs.length && (
                <div className="empty">
                  <Icon name="briefcase" size={32} />
                  <h3>
                    {db.entrepreneurs.length
                      ? "Niciun antreprenor găsit"
                      : "Antreprenorii, pe aceeași hartă"}
                  </h3>
                  <p>
                    {db.entrepreneurs.length
                      ? "Încearcă un alt termen de căutare sau ajustează filtrele."
                      : "Importă lista pentru a vedea legăturile cu comunitățile."}
                  </p>
                  {q && (
                    <button onClick={() => setQ("")}>
                      Șterge căutarea
                    </button>
                  )}
                </div>
              )}
              <ul className="list entrepreneur-list">
                {entrepreneurs.slice(0, LIST_LIMIT).map((e) => {
                  const hasCoords = validLatLng(e.lat, e.lng);
                  const isSelected = selectedEntrepreneurId === e.id;
                  const linkedCommunity = e.communityId
                    ? communityById.get(e.communityId)
                    : undefined;
                  const initials =
                    e.name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase() ?? "")
                      .join("") || "A";
                  const extraEntries = e.extra
                    ? Object.entries(e.extra).filter(([k]) => !k.startsWith("_"))
                    : [];
                  return (
                    <li key={e.id} className={isSelected ? "selected" : ""}>
                      <button
                        type="button"
                        className="record-select entrepreneur-card-btn"
                        aria-expanded={isSelected}
                        onClick={() => {
                          setSelectedEntrepreneurId(isSelected ? undefined : e.id);
                          if (hasCoords) focusPoint(e.lat!, e.lng!);
                        }}
                      >
                        <div className="entrepreneur-card-head">
                          <span className="entrepreneur-avatar" aria-hidden="true">
                            {e.photoUpdatedAt ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={`/api/entrepreneur-photo?id=${encodeURIComponent(e.id)}&v=${encodeURIComponent(e.photoUpdatedAt)}`}
                                alt=""
                                referrerPolicy="no-referrer"
                                onError={(ev) => { ev.currentTarget.hidden = true; }}
                              />
                            ) : null}
                            <span>{initials}</span>
                          </span>
                          <div className="entrepreneur-card-title">
                            <div className="li-main">
                              <b>{e.name}</b>
                              {!hasCoords ? (
                                <span className="badge propus">Fără GPS</span>
                              ) : e.sector ? (
                                <span className="badge sector-pill">{e.sector}</span>
                              ) : null}
                            </div>
                            {e.business && (
                              <div className="entrepreneur-business">{e.business}</div>
                            )}
                            <div className="entrepreneur-meta-row">
                              <span>
                                {[e.locality, e.county, e.country]
                                  .filter(Boolean)
                                  .join(", ") || "Localitate nespecificată"}
                              </span>
                              <span className={`community-chip ${linkedCommunity ? "is-linked" : ""}`}>
                                {linkedCommunity
                                  ? linkedCommunity.name
                                  : e.communityId
                                    ? "Comunitate asociată"
                                    : "Fără comunitate"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </button>

                      {isSelected && (
                        <section className="community-details entrepreneur-details" aria-label={`Detalii ${e.name}`}>
                          <dl className="crm-property-list">
                            {e.sector && (
                              <div>
                                <dt>Domeniu</dt>
                                <dd>{e.sector}</dd>
                              </div>
                            )}
                            {e.phone && (
                              <div>
                                <dt>Telefon</dt>
                                <dd><a href={`tel:${e.phone}`}>{e.phone}</a></dd>
                              </div>
                            )}
                            {e.email && (
                              <div>
                                <dt>Email</dt>
                                <dd><a href={`mailto:${e.email}`}>{e.email}</a></dd>
                              </div>
                            )}
                            {e.address && (
                              <div>
                                <dt>Adresă</dt>
                                <dd>{e.address}</dd>
                              </div>
                            )}
                            {e.siruta && (
                              <div>
                                <dt>SIRUTA</dt>
                                <dd>{e.siruta}</dd>
                              </div>
                            )}
                            {extraEntries.slice(0, 8).map(([k, v]) => (
                              <div key={k}>
                                <dt>{k}</dt>
                                <dd>{v || "—"}</dd>
                              </div>
                            ))}
                          </dl>
                          {e.approx && (
                            <p className="location-note">
                              Poziție orientativă în comunitate, nu adresă exactă.
                            </p>
                          )}
                          {(hasCoords || linkedCommunity) && (
                            <div className="detail-links">
                              {linkedCommunity && (
                                <button
                                  type="button"
                                  className="pill-link-btn"
                                  onClick={() => {
                                    setSelectedId(linkedCommunity.id);
                                    setTab("communities");
                                    focusGeom(
                                      linkedCommunity.geometry,
                                      !!linkedCommunity.locationAccuracy && !linkedCommunity.boundary,
                                    );
                                  }}
                                >
                                  <Icon name="map" size={12} />
                                  <span>Comunitate: {linkedCommunity.name}</span>
                                </button>
                              )}
                              {hasCoords && (
                                <>
                                  <a
                                    className="pill-link"
                                    href={`https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}`}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Google Maps <Icon name="external" size={12} />
                                  </a>
                                  <a
                                    className="pill-link"
                                    href={`https://waze.com/ul?ll=${e.lat},${e.lng}&navigate=yes`}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Waze <Icon name="external" size={12} />
                                  </a>
                                </>
                              )}
                            </div>
                          )}
                        </section>
                      )}

                      {canEdit(access) && (
                        <div className="li-actions">
                          <button
                            type="button"
                            className="entrepreneur-edit-button"
                            onClick={() => setEntrepreneurDetailsTarget(e)}
                          >
                            <Icon name="edit" size={13} />
                            <span>Editează detaliile</span>
                          </button>
                          <button
                            type="button"
                            className="entrepreneur-edit-button"
                            disabled={!!geometryEditRequest || submissionDrawing || placementBusy}
                            onClick={() => setEntrepreneurTarget(e)}
                          >
                            <Icon name="camera" size={13} />
                            <span>Plasează / fotografie</span>
                          </button>
                          <button
                            type="button"
                            className="entrepreneur-drag"
                            disabled={!!geometryEditRequest || submissionDrawing || placementBusy}
                            draggable={!geometryEditRequest && !submissionDrawing && !placementBusy}
                            onClick={() => { startEntrepreneurPlacement(e.id); setPanelOpen(false); }}
                            onDragStart={(event) => {
                              event.dataTransfer.setData("application/x-redi-entrepreneur", e.id);
                              event.dataTransfer.effectAllowed = "move";
                              startEntrepreneurPlacement(e.id);
                            }}
                          >
                            <Icon name="point" size={13} />
                            <span>Trage pe hartă</span>
                          </button>
                          {isAdmin(access) && (
                            <button
                              type="button"
                              className="danger"
                              onClick={() => void removeEntrepreneur(e)}
                            >
                              <Icon name="trash" size={13} />
                              <span>Șterge</span>
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {entrepreneurs.length > LIST_LIMIT && (
                <p className="muted small">
                  Se afișează primii {LIST_LIMIT} din {entrepreneurs.length}.
                </p>
              )}
            </>
          )}

          {tab === "clients" && (
            <>
              {!store.loading && !store.error && filteredDB.clients.length > 0 && (
                <div className="panel-kpi-strip" aria-label="Sumar clienți parteneri">
                  <div>
                    <b>{partners.length.toLocaleString("ro-RO")}</b>
                    <span>Parteneri</span>
                  </div>
                  <div>
                    <b>{filteredDB.clients.length.toLocaleString("ro-RO")}</b>
                    <span>Clienți</span>
                  </div>
                  <div>
                    <b>{filteredDB.clients.filter((c) => validLatLng(c.lat, c.lng)).length.toLocaleString("ro-RO")}</b>
                    <span>Pe hartă</span>
                  </div>
                </div>
              )}
              {canEdit(access) && (
                <button
                  className="primary full-action-btn"
                  onClick={() => setImportTarget("clients")}
                >
                  <Icon name="upload" size={14} />
                  <span>Importă listă de clienți ai unui partener</span>
                </button>
              )}
              {partners.length > 3 && (
                <div className="search-field">
                  <Icon name="search" size={15} />
                  <input
                    aria-label="Caută parteneri"
                    placeholder="Filtrează partenerii…"
                    value={partnerQuery}
                    onChange={(e) => setPartnerQuery(e.target.value)}
                  />
                </div>
              )}
              {!partners.length ? (
                <div className="empty">
                  <Icon name="people" size={32} />
                  <h3>Niciun partener încă</h3>
                  <p>Importă portofoliul unui partener pentru a analiza acoperirea teritorială.</p>
                </div>
              ) : (
                <ul className="list partner-list">
                  {partners
                    .filter(([p]) => !partnerQuery.trim() || norm(p).includes(norm(partnerQuery)))
                    .map(([p, s]) => {
                      const singleCurrency =
                        !s.missingCurrency && s.currencies.size === 1 && s.amount > 0
                          ? [...s.currencies][0]
                          : undefined;
                      const monogram =
                        p
                          .trim()
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((w) => w[0]?.toUpperCase() ?? "")
                          .join("") || "P";
                      const isPartnerOpen = selectedPartner === p;
                      const partnerClients = isPartnerOpen
                        ? filteredDB.clients.filter((c) => c.partner === p)
                        : [];
                      return (
                        <li key={p} className={`partner-card${isPartnerOpen ? " selected" : ""}`}>
                          <button
                            type="button"
                            className="record-select"
                            aria-expanded={isPartnerOpen}
                            onClick={() => setSelectedPartner(isPartnerOpen ? undefined : p)}
                          >
                            <div className="entrepreneur-card-head">
                              <span className="entrepreneur-avatar partner-avatar" aria-hidden="true">
                                <span>{monogram}</span>
                              </span>
                              <div className="entrepreneur-card-title">
                                <div className="li-main">
                                  <b>{p}</b>
                                  <span className="badge client-pill">
                                    {s.n.toLocaleString("ro-RO")} clienți
                                  </span>
                                </div>
                                <div className="entrepreneur-meta-row">
                                  <span>{s.located.toLocaleString("ro-RO")} pe hartă</span>
                                  {singleCurrency && (
                                    <span className="community-chip">
                                      {Math.round(s.amount).toLocaleString("ro-RO")} {singleCurrency}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </button>
                          {isPartnerOpen && partnerClients.length > 0 && (
                            <ul className="partner-client-list" aria-label={`Clienți ${p}`}>
                              {partnerClients.slice(0, 50).map((cl) => (
                                <li key={cl.id}>
                                  <button
                                    type="button"
                                    className="partner-client-select"
                                    disabled={!validLatLng(cl.lat, cl.lng)}
                                    onClick={() => validLatLng(cl.lat, cl.lng) && focusPoint(cl.lat!, cl.lng!)}
                                  >
                                    <b>{cl.name}</b>
                                    <span>
                                      {[
                                        [cl.locality, cl.county].filter(Boolean).join(", "),
                                        cl.amount != null ? `${cl.amount.toLocaleString("ro-RO")}${cl.currency ? ` ${cl.currency}` : ""}` : "",
                                      ].filter(Boolean).join(" · ") || "—"}
                                    </span>
                                  </button>
                                  {isAdmin(access) && (
                                    <button
                                      type="button"
                                      className="danger icon-only-btn"
                                      aria-label={`Șterge clientul ${cl.name}`}
                                      title="Șterge clientul"
                                      onClick={async () => {
                                        if (!confirm(`Ștergeți clientul „${cl.name}”?`)) return;
                                        await store.remove("clients", [cl.id]);
                                        flash("Client șters.");
                                      }}
                                    >
                                      <Icon name="trash" size={13} />
                                    </button>
                                  )}
                                </li>
                              ))}
                              {partnerClients.length > 50 && (
                                <li className="muted small">
                                  Se afișează primii 50 din {partnerClients.length.toLocaleString("ro-RO")} clienți.
                                </li>
                              )}
                            </ul>
                          )}
                          <div className="li-actions">
                            <button
                              onClick={() => {
                                setPartner(p);
                                setTab("overlap");
                              }}
                            >
                              <Icon name="overlap" size={13} />
                              <span>Vezi suprapunerea</span>
                            </button>
                            {isAdmin(access) && (
                              <button
                                className="danger"
                                onClick={async () => {
                                  if (
                                    !confirm(
                                      `Ștergeți toți cei ${s.n} clienți ai partenerului „${p}”?`,
                                    )
                                  )
                                    return;
                                  await store.remove(
                                    "clients",
                                    db.clients
                                      .filter((c) => c.partner === p)
                                      .map((c) => c.id),
                                  );
                                  if (selectedPartner === p) setSelectedPartner(undefined);
                                  flash("Lista partenerului a fost ștearsă.");
                                }}
                              >
                                <Icon name="trash" size={13} />
                                <span>Șterge lista</span>
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                </ul>
              )}
            </>
          )}

          {tab === "overlap" && overlap && (
            <>
              <div className="filter-drawer overlap-controls">
                <div className="row">
                  <label>
                    Nivel agregare
                    <select
                      value={level}
                      onChange={(e) => setLevel(e.target.value as OverlapLevel)}
                    >
                      <option value="locality">Localitate (SIRUTA)</option>
                      <option value="county">Județ</option>
                      <option value="country">Țară</option>
                    </select>
                  </label>
                  <label>
                    Partener
                    <select
                      value={partner}
                      onChange={(e) => setPartner(e.target.value)}
                    >
                      <option value="">Toți partenerii</option>
                      {partners.map(([p]) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              <div className="stats overlap-stats">
                <div>
                  <b>{overlap.summary.areasWithClientsAndCommunities.toLocaleString("ro-RO")}</b>
                  <span>
                    din {overlap.summary.areasWithClients.toLocaleString("ro-RO")} zone cu clienți au și
                    comunități
                  </span>
                </div>
                <div>
                  <b>{overlap.summary.clientsInCommunityAreas.toLocaleString("ro-RO")}</b>
                  <span>
                    din {overlap.summary.clientsTotal.toLocaleString("ro-RO")} clienți sunt în zone cu
                    comunități
                  </span>
                </div>
                <div>
                  <b>{overlap.summary.clientsInsideCommunityShapes.toLocaleString("ro-RO")}</b>
                  <span>clienți chiar în perimetrul unei comunități</span>
                </div>
                {overlap.summary.amountTotal > 0 &&
                  filteredDB.clients.every((c) => !!c.currency) &&
                  new Set(filteredDB.clients.map((c) => c.currency)).size ===
                    1 && (
                    <div>
                      <b>
                        {Math.round(
                          (100 * overlap.summary.amountInCommunityAreas) /
                            overlap.summary.amountTotal,
                        )}
                        %
                      </b>
                      <span>
                        din suma finanțată ajunge în zone cu comunități
                      </span>
                    </div>
                  )}
              </div>
              {overlap.summary.clientsWithoutLocation > 0 && (
                <p className="warn small">
                  {overlap.summary.clientsWithoutLocation} clienți nu au
                  localitate/județ și nu sunt incluși.
                </p>
              )}
              <div className="legend small overlap-legend">
                <span>
                  <i style={{ background: "#10b981" }} /> clienți + comunități
                </span>
                <span>
                  <i style={{ background: "#f97316" }} /> doar clienți
                </span>
                <span>
                  <i style={{ background: "#64748b" }} /> doar comunități
                </span>
              </div>
              {canExport(access) && (
                <div className="btn-row">
                  <button
                    onClick={() =>
                      exportCSV("suprapunere", overlapRows(overlap.rows))
                    }
                  >
                    <Icon name="download" size={13} />
                    <span>Export CSV</span>
                  </button>
                  <button
                    onClick={() =>
                      exportXLSX("suprapunere", overlapRows(overlap.rows))
                    }
                  >
                    <Icon name="download" size={13} />
                    <span>Export Excel</span>
                  </button>
                </div>
              )}
              <div className="table-wrap overlap-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Zonă</th>
                      <th title="Comunități">Com.</th>
                      <th title="Antreprenori">Antr.</th>
                      <th title="Clienți partener">Clienți</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overlap.rows.slice(0, LIST_LIMIT).map((r) => (
                      <tr
                        key={r.key}
                        className={r.clients && r.communities ? "hit" : ""}
                        onClick={() =>
                          validLatLng(r.lat, r.lng) &&
                          setFocus({
                            lat: r.lat,
                            lng: r.lng,
                            zoom:
                              level === "locality"
                                ? 13
                                : level === "county"
                                  ? 9
                                  : 6,
                            nonce: nextNonce(),
                          })
                        }
                      >
                        <td>
                          <b>{r.label}</b>
                          {r.siruta && (
                            <span className="muted small"> · {r.siruta}</span>
                          )}
                        </td>
                        <td>{r.communities || "—"}</td>
                        <td>{r.entrepreneurs || "—"}</td>
                        <td>{r.clients || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </aside>

      <main
        aria-label={module === "map" ? "Harta comunităților" : currentTab.label}
      >
        {tab === "dashboard" ? (
          <AnalyticsWorkspace
            db={db}
            filters={sharedFilters}
            onFiltersChange={updateSharedFilters}
            onExplore={(code) => {
              setQ("");
              setStatusFilter("");
              setHealthOnly(false);
              setUnlocatedOnly(false);
              setCountry(code);
              setModule("map");
              setTab("communities");
              setPanelOpen(true);
            }}
            onNetworkExplore={(kind, value) => {
              setQ("");
              setStatusFilter("");
              setUnlocatedOnly(false);
              setHealthOnly(false);
              if (kind === "entrepreneurs") setSector(value);
              else setPartner(value);
              setModule("map");
              setTab(kind);
              setPanelOpen(true);
            }}
            onSummary={
              access.role !== "public_viewer"
                ? () => setTab("summary")
                : undefined
            }
            loading={store.loading}
            error={store.error}
          />
        ) : tab === "data" ? (
          <DataWorkspace
            access={access}
            db={db}
            filters={sharedFilters}
            onFiltersChange={updateSharedFilters}
            onImport={setImportTarget}
            onManual={() => setManualTarget("communities")}
            onChanged={() => void refreshWorkspace()}
          />
        ) : tab === "administration" ? (
          <AdministrationWorkspace
            access={access}
            onChanged={() => void refreshWorkspace()}
            onExplore={(geometry) => {
              setPreviewGeometry(geometry);
              setModule("map");
              setTab("communities");
              focusGeom(geometry);
            }}
          />
        ) : tab === "summary" ? (
          <CountrySummaryView
            report={selectedSummary}
            canDownload={isAdmin(access)}
          />
        ) : (
          <>
            <div className="map-toolbar">
              <div className="map-toolbar-actions">
                <button
                  aria-pressed={clusterPoints}
                  title="Grupează punctele apropiate"
                  onClick={() => setClusterPoints((v) => !v)}
                >
                  <Icon name="overlap" size={14} />
                  <span>Grupare</span>
                </button>
                <button
                  aria-pressed={hatched}
                  title="Hașurează contururile în culoarea statusului"
                  onClick={() => setHatched((v) => !v)}
                >
                  <Icon name="hatch" size={14} />
                  <span>Hașurare</span>
                </button>
                <button
                  aria-pressed={showLabels}
                  aria-label="Etichete (disponibile de la zoom 10)"
                  title="Etichetele apar la niveluri de zoom apropiate"
                  onClick={() => setShowLabels((v) => !v)}
                >
                  <Icon name="tag" size={14} />
                  <span>Etichete</span>
                </button>
                <span className="map-toolbar-sep" aria-hidden="true" />
                <button onClick={fitAll}>
                  <Icon name="fit" size={14} />
                  <span>Vezi tot</span>
                </button>
              </div>
            </div>
            {geometryEditRequest && (
              <div className="geometry-edit-toolbar">
                <b>Editare geometrie</b>
                <span>
                  Mută punctul sau vârfurile conturului. Salvarea este
                  explicită.
                </span>
                {geometryError && (
                  <p className="error" role="alert">
                    {geometryError}
                  </p>
                )}
                <div className="btn-row">
                  <button disabled={geometryBusy} onClick={leaveGeometryEditor}>
                    Anulează
                  </button>
                  <button
                    className="primary"
                    disabled={geometryBusy || !editedGeometry}
                    onClick={() => void saveEditedGeometry()}
                  >
                    {geometryBusy ? "Se salvează…" : "Salvează"}
                  </button>
                </div>
              </div>
            )}
            {submissionDrawing && (
              <div className="map-mode-notice" role="status">
                Desenează limita propusă · Esc pentru anulare
              </div>
            )}
            {placingEntrepreneur && (
              <div className="map-mode-notice" role="status">
                Alegeți pe hartă poziția pentru {db.entrepreneurs.find((e) => e.id === placingEntrepreneur)?.name}.
                {placementError && <span className="error" role="alert"> {placementError}</span>}
                <button type="button" disabled={placementBusy} onClick={() => setPlacingEntrepreneur(undefined)}>Anulează</button>
              </div>
            )}
            {previewGeometry && (
              <button
                className="clear-preview"
                onClick={() => setPreviewGeometry(undefined)}
              >
                Închide previzualizarea propunerii
              </button>
            )}
            <MapView
              clusterPoints={clusterPoints}
              hatched={hatched}
              editRequest={canEdit(access) ? geometryEditRequest : undefined}
              onGeometryChange={setEditedGeometry}
              canDraw={(canEdit(access) || submissionDrawing) && !placingEntrepreneur}
              proposalMode={submissionDrawing}
              previewGeometry={previewGeometry}
              db={mapDB}
              loading={store.loading}
              showLabels={showLabels}
              selectedId={selectedId}
              focus={focus}
              drawRequest={drawRequest}
              overlap={overlap?.rows}
              onCreateShape={onCreateShape}
              onSelectCommunity={onSelectCommunity}
              placementId={canEdit(access) && !geometryEditRequest && !submissionDrawing ? placingEntrepreneur : undefined}
              onPlaceEntrepreneur={(id, lat, lng) => {
                void placeEntrepreneur(id, lat, lng).catch((error: unknown) =>
                  setPlacementError(error instanceof Error ? error.message : "Poziția nu a putut fi salvată."));
              }}
            />
            <details className="map-key" aria-label="Legenda hărții">
              <summary>
                <span className="legend-dots" aria-hidden="true">
                  <i className="key-validated" />
                  <i className="key-pending" />
                  <i className="key-proposed" />
                </span>
                <span>Legendă</span>
                <Icon name="chevron" size={13} />
              </summary>
              <div className="legend-items">
                <div className="legend-section">
                  <b className="legend-heading">Statut comunități</b>
                  <div className="legend-grid">
                    <span>
                      <i className="swatch-area key-validated" />
                      Validate
                    </span>
                    <span>
                      <i className="swatch-area key-pending" />
                      De validat
                    </span>
                    <span>
                      <i className="swatch-area swatch-dashed key-proposed" />
                      Propuse
                    </span>
                    <span>
                      <i className="swatch-area key-below" />
                      Sub prag
                    </span>
                    <span>
                      <i className="swatch-area key-mixed" />
                      Statusuri mixte
                    </span>
                  </div>
                </div>
                <div className="legend-section">
                  <b className="legend-heading">Rețea & contururi</b>
                  <div className="legend-grid">
                    <span>
                      <i className="key-entrepreneur" />
                      Antreprenori
                    </span>
                    <span>
                      <i className="key-client" />
                      Clienți
                    </span>
                  </div>
                  <p className="boundary-legend-note">
                    Contur administrativ · linie întreruptă lungă = zonă regională; scurtă = propusă
                  </p>
                </div>
              </div>
            </details>
          </>
        )}
        {msg && (
          <div className="toast" role="status">
            {msg}
          </div>
        )}
      </main>

      {canEdit(access) && entrepreneurTarget && (
        <EntrepreneurEditor
          key={entrepreneurTarget.id}
          entrepreneur={db.entrepreneurs.find((e) => e.id === entrepreneurTarget.id) ?? entrepreneurTarget}
          communities={db.communities}
          onPlace={(lat, lng, community) => placeEntrepreneur(entrepreneurTarget.id, lat, lng, community)}
          onPhoto={(revision) => store.setEntrepreneurPhoto(entrepreneurTarget.id, revision)}
          onMap={() => {
            startEntrepreneurPlacement(entrepreneurTarget.id);
            setEntrepreneurTarget(undefined);
            setPanelOpen(false);
          }}
          onDelete={
            isAdmin(access)
              ? async () => { await removeEntrepreneur(entrepreneurTarget); }
              : undefined
          }
          onClose={() => setEntrepreneurTarget(undefined)}
        />
      )}
      {canEdit(access) && entrepreneurDetailsTarget && (
        <EntrepreneurDetailsForm
          key={entrepreneurDetailsTarget.id}
          entrepreneur={entrepreneurDetailsTarget}
          onSave={async (patch) => {
            if (Object.keys(patch).length) await store.update("entrepreneurs", [{ id: entrepreneurDetailsTarget.id, ...patch }]);
            setEntrepreneurDetailsTarget(undefined);
            flash("Antreprenor actualizat.");
          }}
          onDelete={
            isAdmin(access)
              ? async () => { await removeEntrepreneur(entrepreneurDetailsTarget); }
              : undefined
          }
          onClose={() => setEntrepreneurDetailsTarget(undefined)}
        />
      )}
      {canEdit(access) && (draft || editing) && (
        <CommunityForm
          db={db}
          geometry={draft ?? undefined}
          existing={editing ?? undefined}
          onSave={saveCommunity}
          onDelete={
            editing && isAdmin(access)
              ? async () => { await removeCommunity(editing); }
              : undefined
          }
          onCancel={() => {
            setDraft(null);
            setEditing(null);
          }}
        />
      )}
      {canEdit(access) && importTarget && (
        <ImportDialog
          key={importTarget}
          store={store}
          initialTarget={importTarget}
          onSummaryImported={async () => {
            await reloadSummaries();
            setSummaryId(undefined);
            setModule("analytics");
            setTab("summary");
          }}
          onClose={() => setImportTarget(null)}
        />
      )}
      {canEdit(access) && manualTarget && (
        <ManualEntryDialog
          key={manualTarget}
          store={store}
          initialTarget={manualTarget}
          onClose={() => setManualTarget(null)}
          onSaved={async (target) => {
            if (target === "summary") {
              await reloadSummaries();
              setSummaryId(undefined);
              setModule("analytics");
              setTab("summary");
            } else {
              setModule(target === "localities" ? "data" : "map");
              setTab(target === "localities" ? "data" : target);
              setQ("");
              setStatusFilter("");
              setCountryFilter("");
              setUnlocatedOnly(false);
              setHealthOnly(false);
            }
            flash("Înregistrare salvată în baza de date.");
          }}
        />
      )}
      {isAdmin(access) && publicationTarget && (
        <PublicationDialog
          community={publicationTarget}
          onClose={() => setPublicationTarget(undefined)}
          onSaved={() => void store.reload()}
        />
      )}
      {canEdit(access) && coordinateTarget && (
        <CoordinateDialog
          community={coordinateTarget}
          onClose={() => setCoordinateTarget(undefined)}
          onSave={(lat, lng, geocoding) =>
            persistGeometry(
              coordinateTarget.id,
              { type: "Point", coordinates: [lng, lat] },
              coordinateTarget.geometry,
              geocoding,
            )
          }
        />
      )}
      {authOpen && (
        <AuthDialog
          onClose={() => setAuthOpen(false)}
          onSuccess={() => window.location.reload()}
        />
      )}
      {proposalOpen && (
        <ProposalDialog
          initialValues={proposalDraft}
          geometry={proposalGeometry}
          onClose={() => setProposalOpen(false)}
          onDraw={(fields) => {
            setProposalDraft(fields);
            setProposalOpen(false);
            setPlacingEntrepreneur(undefined);
            setSubmissionDrawing(true);
            setModule("map");
            setTab("communities");
            setPanelOpen(false);
            setDrawRequest({ shape: "Polygon", nonce: nextNonce() });
          }}
        />
      )}
    </div>
  );
}
