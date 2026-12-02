"use client";
import { useState } from "react";
import { createClient } from "@/utils/supabase/client";
import Dialog from "./Dialog";
import Icon, { BrandLogo } from "./Icon";

/** Passwordless sign-in: a one-time code is emailed from the organisation's mailbox. */
export default function AuthDialog({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resent, setResent] = useState(false);

  const requestCode = async (isResend = false) => {
    setBusy(true);
    setError("");
    setResent(false);
    try {
      const r = await fetch("/api/auth/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? "Codul nu a putut fi trimis.");
      setStep("code");
      if (isResend) setResent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog labelledBy="auth-title" onClose={onClose}>
      <form
        className="modal auth-modal"
        onSubmit={async (e) => {
          e.preventDefault();
          if (step === "email") return void requestCode(false);
          setBusy(true);
          setError("");
          try {
            const { error } = await createClient().auth.verifyOtp({
              email: email.trim(),
              token: code.trim(),
              type: "email",
            });
            if (error) throw error;
            onSuccess();
          } catch {
            setError("Cod invalid sau expirat. Verifică cifrele sau cere un cod nou.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="auth-header">
          <span className="auth-brand-badge" aria-hidden="true">
            <BrandLogo size={26} />
          </span>
          <span className="auth-kicker">
            {step === "email" ? "Acces securizat · RediGSI" : "Pasul 2 din 2 · Verificare"}
          </span>
          <h2 id="auth-title">
            {step === "email" ? "Intră în spațiul de lucru" : "Introdu codul primit"}
          </h2>
          <p className="auth-subtitle">
            {step === "email"
              ? "Primești pe email un cod unic de autentificare, fără parolă."
              : "Dacă adresa are acces în registru, codul ajunge în câteva secunde. Verifică și folderul Spam."}
          </p>
        </div>

        {step === "code" && (
          <div className="auth-email-pill">
            <Icon name="mail" size={14} />
            <span title={email.trim()}>{email.trim()}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep("email");
                setCode("");
                setError("");
                setResent(false);
              }}
            >
              Schimbă
            </button>
          </div>
        )}

        <div className="auth-body">
          {step === "email" ? (
            <label className="auth-field">
              <span>Adresă de email</span>
              <div className="auth-input-wrap">
                <Icon name="mail" size={16} />
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="nume@organizatie.org"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </label>
          ) : (
            <label className="auth-field">
              <span>Cod unic de autentificare</span>
              <input
                className="auth-otp-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="••••••"
                pattern="[0-9]{6,10}"
                maxLength={10}
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
            </label>
          )}

          {resent && !error && (
            <p className="auth-resent" role="status">
              <Icon name="check" size={14} />
              <span>Am trimis un cod nou pe email.</span>
            </p>
          )}

          {error && (
            <p className="error auth-error" role="alert">
              {error}
            </p>
          )}

          <button className="primary auth-submit" disabled={busy}>
            <span>
              {busy
                ? "Se procesează…"
                : step === "email"
                  ? "Continuă cu emailul"
                  : "Autentificare"}
            </span>
            {!busy && <Icon name="arrow" size={15} />}
          </button>
        </div>

        {step === "email" ? (
          <div className="auth-footer-note">
            <Icon name="shield" size={14} />
            <span>Accesul în spațiul intern este acordat de un administrator REDI.</span>
          </div>
        ) : (
          <div className="auth-resend-row">
            <span>Nu a ajuns codul?</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void requestCode(true)}
            >
              Retrimite codul
            </button>
          </div>
        )}

        <button
          type="button"
          className="auth-close"
          aria-label="Închide fereastra de autentificare"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </form>
    </Dialog>
  );
}
