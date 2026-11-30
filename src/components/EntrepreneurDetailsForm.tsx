"use client";

import { useState } from "react";
import { normCountry, normSiruta } from "@/lib/geo";
import type { Entrepreneur } from "@/lib/types";
import Dialog from "./Dialog";

type Field = "name" | "business" | "sector" | "phone" | "email" | "address" |
  "siruta" | "locality" | "municipality" | "county" | "region" | "country";
type Values = Record<Field, string>;
type Patch = Partial<Record<Field, string | null>>;

const fields: { key: Field; label: string; type?: string }[] = [
  { key: "name", label: "Nume antreprenor" },
  { key: "business", label: "Firmă / afacere" },
  { key: "sector", label: "Domeniu" },
  { key: "phone", label: "Telefon", type: "tel" },
  { key: "email", label: "Email", type: "email" },
  { key: "address", label: "Adresă" },
  { key: "siruta", label: "Cod SIRUTA" },
  { key: "locality", label: "Localitate" },
  { key: "municipality", label: "Municipiu" },
  { key: "county", label: "Județ" },
  { key: "region", label: "Regiune" },
  { key: "country", label: "Țară" },
];

export default function EntrepreneurDetailsForm({ entrepreneur, onSave, onClose }: {
  entrepreneur: Entrepreneur;
  onSave: (patch: Patch) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Values>(() => ({
    name: entrepreneur.name,
    business: entrepreneur.business ?? "",
    sector: entrepreneur.sector ?? "",
    phone: entrepreneur.phone ?? "",
    email: entrepreneur.email ?? "",
    address: entrepreneur.address ?? "",
    siruta: entrepreneur.siruta ?? "",
    locality: entrepreneur.locality ?? "",
    municipality: entrepreneur.municipality ?? "",
    county: entrepreneur.county ?? "",
    region: entrepreneur.region ?? "",
    country: entrepreneur.country,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const close = () => { if (!saving) onClose(); };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!values.name.trim() || !values.country.trim()) {
      setError("Completați numele și țara.");
      return;
    }
    if (values.siruta.trim() && !normSiruta(values.siruta)) {
      setError("Introduceți un cod SIRUTA valid.");
      return;
    }
    const patch: Patch = {};
    for (const { key } of fields) {
      if (values[key] === (entrepreneur[key] ?? "")) continue;
      const value = values[key].trim();
      patch[key] = key === "country" ? normCountry(value)
        : key === "siruta" ? normSiruta(value) ?? ""
        : key === "municipality" && !value ? null : value;
    }
    setSaving(true);
    setError("");
    try { await onSave(patch); }
    catch (e) { setError(e instanceof Error ? e.message : "Salvarea a eșuat. Reîncercați."); }
    finally { setSaving(false); }
  };
  return (
    <Dialog labelledBy="entrepreneur-details-title" onClose={close}>
      <form className="modal wide" onSubmit={submit}>
        <h2 id="entrepreneur-details-title">Editează antreprenorul</h2>
        <p className="muted small">Modificarea datelor teritoriale nu mută pinul și nu schimbă automat comunitatea asociată. Folosiți „Plasează / fotografie” pentru poziție sau comunitate.</p>
        <fieldset disabled={saving} className="manual-fields">
          {fields.map(({ key, label, type }) => (
            <label key={key}>{label}{key === "name" || key === "country" ? " *" : ""}
              <input autoFocus={key === "name"} required={key === "name" || key === "country"}
                type={type ?? "text"} value={values[key]}
                onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
            </label>
          ))}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" disabled={saving} onClick={close}>Renunță</button>
          <button type="submit" className="primary" disabled={saving}>{saving ? "Se salvează…" : "Salvează"}</button>
        </div>
      </form>
    </Dialog>
  );
}
