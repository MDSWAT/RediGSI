"use client";

import { useState } from "react";
import { normCountry, normSiruta } from "@/lib/geo";
import type { Entrepreneur } from "@/lib/types";
import Dialog from "./Dialog";
import Icon from "./Icon";

type Field = "name" | "business" | "sector" | "phone" | "email" | "address" |
  "siruta" | "locality" | "municipality" | "county" | "region" | "country";
type Values = Record<Field, string>;
type Patch = Partial<Record<Field, string | null>>;

const fieldGroups: { title: string; items: { key: Field; label: string; type?: string; placeholder?: string }[] }[] = [
  {
    title: "Identitate și activitate",
    items: [
      { key: "name", label: "Nume antreprenor", placeholder: "Nume și prenume" },
      { key: "business", label: "Firmă / afacere", placeholder: "Denumire comercială" },
      { key: "sector", label: "Domeniu de activitate", placeholder: "ex. Construcții, Comerț, Agricultură" },
    ],
  },
  {
    title: "Date de contact",
    items: [
      { key: "phone", label: "Telefon", type: "tel", placeholder: "+40 …" },
      { key: "email", label: "Email", type: "email", placeholder: "contact@exemplu.ro" },
      { key: "address", label: "Adresă", placeholder: "Stradă, număr (opțional)" },
    ],
  },
  {
    title: "Localizare administrativă",
    items: [
      { key: "country", label: "Țară", placeholder: "RO" },
      { key: "region", label: "Regiune" },
      { key: "county", label: "Județ" },
      { key: "municipality", label: "Municipiu" },
      { key: "locality", label: "Localitate" },
      { key: "siruta", label: "Cod SIRUTA" },
    ],
  },
];
const fields = fieldGroups.flatMap((g) => g.items);

export default function EntrepreneurDetailsForm({ entrepreneur, onSave, onDelete, onClose }: {
  entrepreneur: Entrepreneur;
  onSave: (patch: Patch) => Promise<void>;
  onDelete?: () => Promise<void>;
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
        <div className="modal-head-block">
          <span className="modal-kicker">Registru antreprenori</span>
          <h2 id="entrepreneur-details-title">Editează antreprenorul</h2>
          <p className="muted small">
            Modificarea datelor teritoriale nu mută pinul și nu schimbă automat comunitatea asociată. Folosiți „Plasează / fotografie” pentru poziție sau comunitate.
          </p>
        </div>

        <div className="editor-sections">
          {fieldGroups.map((group) => (
            <fieldset key={group.title} disabled={saving} className="editor-section form-fieldset">
              <legend className="editor-section-legend">{group.title}</legend>
              <div className="manual-fields">
                {group.items.map(({ key, label, type, placeholder }) => (
                  <label key={key}>
                    {label}{key === "name" || key === "country" ? " *" : ""}
                    <input
                      autoFocus={key === "name"}
                      required={key === "name" || key === "country"}
                      type={type ?? "text"}
                      placeholder={placeholder}
                      value={values[key]}
                      onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {onDelete && (
            <button
              type="button"
              className="danger modal-delete-btn"
              disabled={saving}
              onClick={() => {
                setSaving(true);
                setError("");
                void onDelete()
                  .catch((e: unknown) => setError(e instanceof Error ? e.message : "Ștergerea a eșuat."))
                  .finally(() => setSaving(false));
              }}
            >
              <Icon name="trash" size={14} />
              <span>Șterge antreprenorul</span>
            </button>
          )}
          <button type="button" disabled={saving} onClick={close}>Renunță</button>
          <button type="submit" className="primary" disabled={saving}>{saving ? "Se salvează…" : "Salvează"}</button>
        </div>
        <button
          type="button"
          className="modal-close"
          aria-label="Închide fereastra"
          disabled={saving}
          onClick={close}
        >
          <Icon name="close" size={16} />
        </button>
      </form>
    </Dialog>
  );
}
