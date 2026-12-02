import { BOUNDARY_SCOPE_LABELS } from "@/lib/boundaries";
import { ACCURACY_LABELS } from "@/lib/geocoding";
import { center } from "@/lib/geo";
import type { Community } from "@/lib/types";
import Icon from "./Icon";

export default function CommunityDetails({
  community: c,
}: {
  community: Community;
}) {
  const point = c.geometry ? center(c.geometry) : null;
  const extraEntries = c.extra
    ? Object.entries(c.extra).filter(([k]) => !k.startsWith("_"))
    : [];
  const hasProperties =
    !!c.classification || c.population != null || extraEntries.length > 0;

  return (
    <section className="community-details" aria-label={`Detalii ${c.name}`}>
      {c.boundary && (
        <div className="boundary-description">
          <b>
            {BOUNDARY_SCOPE_LABELS[c.boundary.scope]}: {c.boundary.name}
          </b>
          <p>
            Contur administrativ simplificat pentru afișare, nu granița
            comunității Roma.
            {c.boundary.scope !== "locality" &&
              " Acoperă o zonă mai mare decât localitatea sau cartierul din sursă."}
            {!c.boundary.referencePoint &&
              " Poziția exactă a localității rămâne neconfirmată."}
          </p>
          <p className="boundary-meta">
            {c.boundary.level} · an sursă: {c.boundary.year} · {c.boundary.source}
          </p>
          <div className="detail-links">
            <a href={c.boundary.sourceURL} target="_blank" rel="noreferrer">
              Datele conturului <Icon name="external" size={12} />
            </a>
            <a
              href={
                c.boundary.licenseURL.startsWith("https://")
                  ? c.boundary.licenseURL
                  : "https://www.geoboundaries.org/api.html"
              }
              target="_blank"
              rel="noreferrer"
            >
              {c.boundary.license} <Icon name="external" size={12} />
            </a>
          </div>
        </div>
      )}
      {!c.boundary && c.locationAccuracy && (
        <p className="location-note">
          {c.geometry
            ? "Poziție orientativă: centrul localității sau al municipalității, din GeoNames. Nu delimitează comunitatea."
            : "Localizare neconfirmată. Înregistrarea este păstrată integral, fără un punct presupus pe hartă."}
        </p>
      )}
      {c.geocoding && (
        <p className="location-note">
          Sugestie de geocodare aleasă manual:{" "}
          {ACCURACY_LABELS[c.geocoding.accuracy]} · {c.geocoding.source}.
        </p>
      )}
      {c.geometrySource === "manual_correction" && (
        <p className="location-note">
          Geometrie corectată manual. Precizia nu este confirmată automat;
          conturul original rămâne în istoric.
        </p>
      )}
      {hasProperties && (
        <dl className="crm-property-list">
          {c.classification && (
            <div>
              <dt>Clasificare</dt>
              <dd>{c.classification}</dd>
            </div>
          )}
          {c.population != null && (
            <div>
              <dt>Populație estimată</dt>
              <dd>{c.population.toLocaleString("ro-RO")}</dd>
            </div>
          )}
          {extraEntries.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v || "—"}</dd>
            </div>
          ))}
        </dl>
      )}
      {c.notes && <p className="crm-note-box">{c.notes}</p>}
      {point && (
        <div className="detail-links">
          <a
            className="pill-link"
            href={`https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`}
            target="_blank"
            rel="noreferrer"
          >
            Google Maps <Icon name="external" size={12} />
          </a>
          <a
            className="pill-link"
            href={`https://waze.com/ul?ll=${point.lat},${point.lng}&navigate=yes`}
            target="_blank"
            rel="noreferrer"
          >
            Waze <Icon name="external" size={12} />
          </a>
        </div>
      )}
      {c.extra?._sourceSheet && (
        <p className="small muted provenance-line">
          Sursă: {c.extra._sourceSheet}.html · rând {c.extra._sourceRow}.
          Cifrele din recensământ și estimările alternative nu se adună.
        </p>
      )}
      {c.extra?._geonamesId && (
        <a
          className="geonames-link"
          href={`https://www.geonames.org/${encodeURIComponent(c.extra._geonamesId)}`}
          target="_blank"
          rel="noreferrer"
        >
          Verifică localizarea în GeoNames · CC BY 4.0{" "}
          <Icon name="external" size={12} />
        </a>
      )}
    </section>
  );
}
