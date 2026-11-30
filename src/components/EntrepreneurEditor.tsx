"use client";

import { useMemo, useRef, useState } from "react";
import { communityPlacement, norm, validLatLng } from "@/lib/geo";
import type { Community, Entrepreneur } from "@/lib/types";
import Dialog from "./Dialog";

export default function EntrepreneurEditor({
  entrepreneur, communities, onPlace, onMap, onPhoto, onClose,
}: {
  entrepreneur: Entrepreneur;
  communities: Community[];
  onPlace: (lat: number, lng: number, community?: Community) => Promise<void>;
  onMap: () => void;
  onPhoto: (revision: string | null) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [lat, setLat] = useState(entrepreneur.lat?.toString() ?? "");
  const [lng, setLng] = useState(entrepreneur.lng?.toString() ?? "");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File>();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const matches = useMemo(() => {
    const search = norm(query);
    return communities.filter((c) => !search ||
      norm([c.name, c.locality, c.county, c.country].join(" ")).includes(search)).slice(0, 50)
      .map((community) => ({ community, position: communityPlacement(community) }));
  }, [communities, query]);
  const chosen = matches.find((entry) => entry.community.id === selected);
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
    setMessage(remove ? "Fotografia a fost eliminată." : "Fotografia a fost salvată.");
    setUrl("");
    setFile(undefined);
    if (fileInput.current) fileInput.current.value = "";
  };
  return (
    <Dialog labelledBy="entrepreneur-editor-title" onClose={onClose}>
      <div className="modal entrepreneur-editor">
        <h2 id="entrepreneur-editor-title">Plasare și fotografie</h2>
        <p className="muted">{entrepreneur.name}</p>
        <h3>Poziție pe hartă</h3>
        <p className="small muted">Trageți din listă sau alegeți un punct pe hartă. Coordonatele pot fi introduse și de la tastatură.</p>
        <button type="button" disabled={busy} onClick={onMap}>Alege pe hartă</button>
        <div className="row">
          <label>Latitudine<input type="number" step="any" min="-90" max="90" value={lat} onChange={(e) => setLat(e.target.value)} /></label>
          <label>Longitudine<input type="number" step="any" min="-180" max="180" value={lng} onChange={(e) => setLng(e.target.value)} /></label>
        </div>
        <button type="button" disabled={busy} onClick={() => void run(async () => {
          if (!lat.trim() || !lng.trim() || !validLatLng(Number(lat), Number(lng))) throw new Error("Introduceți coordonate valide WGS84.");
          await onPlace(Number(lat), Number(lng));
        })}>Salvează coordonatele</button>
        <h3>Leagă de o comunitate</h3>
        <p className="small muted">Poziția este orientativă, nu adresa exactă. Comunitățile fără localizare nu pot fi alese.</p>
        <label>Caută comunitatea<input value={query} onChange={(e) => { setQuery(e.target.value); setSelected(""); }} /></label>
        <label>Comunitate
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">Selectează…</option>
            {matches.map(({ community, position }) => (
              <option key={community.id} value={community.id} disabled={!position}>
                {[community.name, community.locality, community.county, community.country].filter(Boolean).join(" · ")}{!position ? " — fără localizare" : ""}
              </option>
            ))}
          </select>
        </label>
        <p className="small muted">Se afișează maximum 50 de rezultate; căutați după nume sau localitate.</p>
        <button type="button" disabled={busy || !chosen?.position} onClick={() => {
          if (chosen?.position) void run(() => onPlace(chosen.position!.lat, chosen.position!.lng, chosen.community));
        }}>Plasează în comunitate</button>
        <h3>Fotografie</h3>
        <p className="small muted">JPEG, PNG sau WebP, maximum 1 MB, sau un URL HTTPS. Fotografiile sunt vizibile celor care pot vedea antreprenorul; pe înregistrările publice apar automat public. Gazda unui URL extern poate vedea accesările.</p>
        <label>Fișier imagine<input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0])} /></label>
        <label>URL imagine<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></label>
        <div className="btn-row">
          <button type="button" className="primary" disabled={busy} onClick={() => void run(() => savePhoto())}>Salvează fotografia</button>
          {entrepreneur.photoUpdatedAt && <button type="button" disabled={busy} onClick={() => void run(() => savePhoto(true))}>Elimină fotografia</button>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <button type="button" disabled={busy} onClick={onClose}>Închide</button>
      </div>
    </Dialog>
  );
}
