"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { communityPlacement, norm, validLatLng } from "@/lib/geo";
import type { Community, Entrepreneur } from "@/lib/types";
import Dialog from "./Dialog";
import Icon from "./Icon";

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "A"
  );
}

export default function EntrepreneurEditor({
  entrepreneur, communities, onPlace, onMap, onPhoto, onDelete, onClose,
}: {
  entrepreneur: Entrepreneur;
  communities: Community[];
  onPlace: (lat: number, lng: number, community?: Community) => Promise<void>;
  onMap: () => void;
  onPhoto: (revision: string | null) => void;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [lat, setLat] = useState(entrepreneur.lat?.toString() ?? "");
  const [lng, setLng] = useState(entrepreneur.lng?.toString() ?? "");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File>();
  const [imgBroken, setImgBroken] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const filePreview = useMemo(() => (file ? URL.createObjectURL(file) : undefined), [file]);
  useEffect(() => {
    return () => {
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, [filePreview]);

  const matches = useMemo(() => {
    const search = norm(query);
    return communities.filter((c) => !search ||
      norm([c.name, c.locality, c.county, c.country].join(" ")).includes(search)).slice(0, 50)
      .map((community) => ({ community, position: communityPlacement(community) }));
  }, [communities, query]);
  const chosen = matches.find((entry) => entry.community.id === selected);
  const close = () => { if (!busy) onClose(); };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setMessage("");
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : "Operația nu a reușit."); }
    finally { setBusy(false); }
  };

  const savePhoto = async (remove = false) => {
    let data: string | undefined;
    if (!remove && file) {
      if (file.size > 1048576) throw new Error("Fotografia poate avea cel mult 1 MB.");
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
        throw new Error("Folosiți o imagine JPEG, PNG sau WebP.");
      data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("Fișierul nu a putut fi citit."));
        reader.readAsDataURL(file);
      });
    }
    if (!remove && !data && !url.trim()) throw new Error("Alegeți un fișier sau introduceți un URL HTTPS.");
    if (!remove && data && url.trim()) throw new Error("Alegeți un singur mod: fișier sau URL.");
    const response = await fetch("/api/entrepreneur-photo", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: entrepreneur.id, url: !remove && !data ? url.trim() : null, data: data ?? null, type: data ? file?.type : null }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Fotografia nu a putut fi salvată.");
    onPhoto(result.revision);
    setImgBroken(false);
    setMessage(remove ? "Fotografia a fost eliminată." : "Fotografia a fost salvată.");
    setUrl("");
    setFile(undefined);
    if (fileInput.current) fileInput.current.value = "";
  };

  const previewSrc =
    filePreview ??
    (url.trim().startsWith("https://") ? url.trim() : undefined) ??
    (!imgBroken && entrepreneur.photoUpdatedAt
      ? `/api/entrepreneur-photo?id=${encodeURIComponent(entrepreneur.id)}&v=${encodeURIComponent(entrepreneur.photoUpdatedAt)}`
      : undefined);

  const hasCoords = validLatLng(entrepreneur.lat, entrepreneur.lng);

  return (
    <Dialog labelledBy="entrepreneur-editor-title" onClose={close}>
      <div className="modal wide entrepreneur-editor">
        <div className="modal-hero">
          <span className="entrepreneur-avatar large" aria-hidden="true">
            {previewSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewSrc}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setImgBroken(true)}
              />
            ) : (
              initials(entrepreneur.name)
            )}
          </span>
          <div className="modal-hero-copy">
            <span className="modal-kicker">Profil &amp; localizare</span>
            <h2 id="entrepreneur-editor-title">Plasare și fotografie</h2>
            <p className="modal-subtitle">
              <b>{entrepreneur.name}</b>
              {entrepreneur.business ? ` · ${entrepreneur.business}` : ""}
              {[entrepreneur.locality, entrepreneur.county].filter(Boolean).length
                ? ` · ${[entrepreneur.locality, entrepreneur.county].filter(Boolean).join(", ")}`
                : ""}
            </p>
          </div>
          <span className={`badge ${hasCoords ? "validat" : "propus"}`}>
            {hasCoords ? (entrepreneur.approx ? "Poziție orientativă" : "Localizat GPS") : "Fără coordonate"}
          </span>
        </div>

        <div className="editor-sections">
          <section className="editor-section">
            <div className="editor-section-head">
              <div>
                <h3>Poziție pe hartă</h3>
                <p className="small muted">Alegeți direct pe hartă sau introduceți coordonate WGS84 exacte.</p>
              </div>
              <button type="button" className="pick-map-btn" disabled={busy} onClick={onMap}>
                <Icon name="point" size={15} />
                <span>Alege pe hartă</span>
              </button>
            </div>
            <div className="row">
              <label>
                Latitudine
                <input
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  placeholder="ex. 44.4268"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                />
              </label>
              <label>
                Longitudine
                <input
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  placeholder="ex. 26.1025"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(async () => {
                  if (!lat.trim() || !lng.trim() || !validLatLng(Number(lat), Number(lng))) {
                    throw new Error("Introduceți coordonate valide WGS84.");
                  }
                  await onPlace(Number(lat), Number(lng));
                })}
              >
                Salvează coordonatele
              </button>
            </div>
          </section>

          <section className="editor-section">
            <div className="editor-section-head">
              <div>
                <h3>Leagă de o comunitate</h3>
                <p className="small muted">Plasare orientativă în centrul comunității (maximum 50 rezultate afișate).</p>
              </div>
            </div>
            <div className="manual-fields">
              <label>
                Caută comunitatea
                <div className="search-field">
                  <Icon name="search" size={14} />
                  <input
                    placeholder="Nume, localitate sau județ…"
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setSelected(""); }}
                  />
                </div>
              </label>
              <label>
                Comunitate
                <select value={selected} onChange={(e) => setSelected(e.target.value)}>
                  <option value="">Selectează…</option>
                  {matches.map(({ community, position }) => (
                    <option key={community.id} value={community.id} disabled={!position}>
                      {[community.name, community.locality, community.county, community.country].filter(Boolean).join(" · ")}{!position ? " — fără localizare" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="btn-row">
              <button
                type="button"
                disabled={busy || !chosen?.position}
                onClick={() => {
                  if (chosen?.position) void run(() => onPlace(chosen.position!.lat, chosen.position!.lng, chosen.community));
                }}
              >
                <Icon name="map" size={14} />
                <span>Plasează în comunitate</span>
              </button>
            </div>
          </section>

          <section className="editor-section">
            <div className="editor-section-head">
              <div>
                <h3>Fotografie</h3>
                <p className="small muted">
                  JPEG, PNG sau WebP (max. 1 MB) ori un URL HTTPS. Vizibilă conform drepturilor asupra înregistrării.
                </p>
              </div>
            </div>
            <div className="manual-fields">
              <label>
                Fișier imagine
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    setFile(e.target.files?.[0]);
                    setImgBroken(false);
                  }}
                />
              </label>
              <label>
                URL imagine (HTTPS)
                <input
                  type="url"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setImgBroken(false);
                  }}
                  placeholder="https://…"
                />
              </label>
            </div>
            <div className="btn-row">
              <button type="button" className="primary" disabled={busy} onClick={() => void run(() => savePhoto())}>
                <Icon name="camera" size={14} />
                <span>Salvează fotografia</span>
              </button>
              {entrepreneur.photoUpdatedAt && (
                <button type="button" className="danger" disabled={busy} onClick={() => void run(() => savePhoto(true))}>
                  Elimină fotografia
                </button>
              )}
            </div>
          </section>
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        {message && (
          <p className="status-banner" role="status">
            <Icon name="check" size={14} />
            <span>{message}</span>
          </p>
        )}

        <div className="actions">
          {onDelete && (
            <button
              type="button"
              className="danger modal-delete-btn"
              disabled={busy}
              onClick={() => void run(onDelete)}
            >
              <Icon name="trash" size={14} />
              <span>Șterge antreprenorul</span>
            </button>
          )}
          <button type="button" disabled={busy} onClick={close}>Închide</button>
        </div>

        <button
          type="button"
          className="modal-close"
          aria-label="Închide fereastra"
          disabled={busy}
          onClick={close}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </Dialog>
  );
}
