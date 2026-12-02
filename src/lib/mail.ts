import "server-only";

/** Hostinger Mail API (Agentic Mail). The sender is the mailbox matching HOSTINGER_MAIL_FROM. */
const API = "https://api.mail.hostinger.com/api/v1";
let mailboxId: Promise<string> | undefined;

export class MailError extends Error {}

function token() {
  const value = process.env.HOSTINGER_MAIL_API_TOKEN;
  if (!value) throw new MailError("Trimiterea emailurilor nu este configurată (HOSTINGER_MAIL_API_TOKEN).");
  return value;
}

async function resolveMailbox(): Promise<string> {
  const from = process.env.HOSTINGER_MAIL_FROM?.toLowerCase();
  const response = await fetch(`${API}/me`, {
    headers: { Authorization: `Bearer ${token()}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new MailError(`Contul de email nu poate fi accesat (${response.status}).`);
  const body = (await response.json()) as { data?: { mailboxes?: { resourceId: string; address: string }[] } };
  const boxes = body.data?.mailboxes ?? [];
  const box = boxes.find((b) => b.address.toLowerCase() === from) ?? (from ? undefined : boxes[0]);
  if (!box) throw new MailError("Căsuța HOSTINGER_MAIL_FROM nu este accesibilă cu tokenul configurat.");
  return box.resourceId;
}

export async function sendMail(message: { to: string; subject: string; text: string; html: string }) {
  mailboxId ??= resolveMailbox().catch((error) => {
    mailboxId = undefined;
    throw error;
  });
  const response = await fetch(`${API}/mailboxes/${await mailboxId}/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      to: [message.to],
      displayName: process.env.HOSTINGER_MAIL_DISPLAY_NAME || "REDI GIS",
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new MailError(`Emailul nu a putut fi trimis (${response.status}).`);
}

const escapeHTML = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO_STACK =
  "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

function emailLayout({
  preheader,
  badge,
  title,
  bodyHtml,
  footerNote,
}: {
  preheader: string;
  badge: string;
  title: string;
  bodyHtml: string;
  footerNote: string;
}) {
  return `<!DOCTYPE html>
<html lang="ro">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHTML(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6f9;font-family:${FONT_STACK};color:#101828;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
    ${escapeHTML(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f6f9;padding:36px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:500px;background-color:#ffffff;border:1px solid #e4e7ec;border-radius:16px;box-shadow:0 8px 28px rgba(16,24,40,0.06);overflow:hidden;">
          <tr>
            <td style="height:4px;background:linear-gradient(90deg,#2563eb 0%,#0d9488 100%);background-color:#2563eb;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 32px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="center" valign="middle" width="34" height="34" style="width:34px;height:34px;background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:9px;color:#2563eb;font-weight:800;font-size:15px;line-height:34px;text-align:center;">
                          &#9678;
                        </td>
                        <td style="padding-left:10px;">
                          <div style="font-size:15px;font-weight:700;letter-spacing:-0.02em;color:#101828;line-height:1.2;">RediGSI</div>
                          <div style="font-size:11px;font-weight:500;color:#667085;line-height:1.3;">Roma Community Map</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#f2f4f7;color:#475467;font-size:11px;font-weight:600;letter-spacing:0.01em;">
                      ${escapeHTML(badge)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 28px;">
              <h1 style="margin:0 0 10px;font-size:21px;font-weight:700;letter-spacing:-0.02em;line-height:1.3;color:#101828;">
                ${escapeHTML(title)}
              </h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 24px;background-color:#f9fafb;border-top:1px solid #eaecf0;">
              <p style="margin:0;font-size:12px;line-height:1.55;color:#667085;">
                ${escapeHTML(footerNote)}
              </p>
              <p style="margin:10px 0 0;font-size:11px;line-height:1.4;color:#98a2b3;">
                REDI &middot; Roma Entrepreneurship Development Initiative &middot; RediGSI Workspace
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function codeEmail(code: string) {
  const safeCode = escapeHTML(code);
  return {
    subject: `${code} este codul tău de autentificare RediGSI`,
    text: [
      `Codul tău de autentificare RediGSI este: ${code}`,
      "",
      "Introdu acest cod în fereastra de autentificare pentru a accesa spațiul de lucru.",
      "Codul este valabil pentru o singură utilizare și expiră în câteva minute.",
      "",
      "Dacă nu ai solicitat acest cod, poți ignora acest mesaj în siguranță.",
    ].join("\n"),
    html: emailLayout({
      preheader: `Codul tău unic de autentificare RediGSI este ${code}. Valabil pentru o singură utilizare.`,
      badge: "Autentificare",
      title: "Codul tău de autentificare",
      bodyHtml: `
              <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475467;">
                Folosește codul unic de mai jos în fereastra deschisă în aplicație pentru a intra în spațiul de lucru, fără parolă.
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
                <tr>
                  <td align="center" style="padding:20px 18px;background-color:#f8fafc;border:1px solid #dbeafe;border-radius:12px;">
                    <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#667085;margin-bottom:8px;">
                      Cod unic de acces
                    </div>
                    <div style="font-family:${MONO_STACK};font-size:32px;font-weight:700;letter-spacing:8px;color:#1d4ed8;line-height:1.2;padding-left:8px;">
                      ${safeCode}
                    </div>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:13px;line-height:1.55;color:#667085;">
                Codul expiră în câteva minute și poate fi folosit <strong style="color:#344054;font-weight:600;">o singură dată</strong>. Nu transmite acest cod altor persoane.
              </p>`,
      footerNote:
        "Dacă nu ai cerut acest cod de autentificare, poți ignora acest mesaj în siguranță — contul tău rămâne protejat.",
    }),
  };
}

export function inviteEmail(origin: string) {
  const safeOrigin = escapeHTML(origin);
  return {
    subject: "Invitație în spațiul de lucru RediGSI",
    text: [
      "Ai primit acces în spațiul de lucru RediGSI (Roma Community Map).",
      "",
      "Cum te autentifici:",
      `1. Deschide ${origin}`,
      "2. Apasă butonul „Autentificare” din colțul dreapta-sus",
      "3. Introdu această adresă de email pentru a primi un cod unic (fără parolă)",
      "",
      "Dacă nu recunoști această invitație, poți ignora mesajul.",
    ].join("\n"),
    html: emailLayout({
      preheader: "Un administrator ți-a acordat acces la platforma RediGSI — Roma Community Map.",
      badge: "Invitație acces",
      title: "Ai primit acces în RediGSI",
      bodyHtml: `
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475467;">
                Un administrator ți-a configurat contul în spațiul de lucru <strong style="color:#101828;font-weight:600;">RediGSI — Roma Community Map</strong>. Autentificarea se face rapid pe bază de cod trimis pe email, fără parolă.
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;background-color:#f8fafc;border:1px solid #eaecf0;border-radius:12px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#667085;margin-bottom:10px;">
                      Pași de conectare
                    </div>
                    <div style="font-size:13px;line-height:1.65;color:#344054;">
                      <strong style="color:#2563eb;">1.</strong> Deschide platforma din butonul de mai jos<br>
                      <strong style="color:#2563eb;">2.</strong> Apasă pe <strong>Autentificare</strong> în dreapta-sus<br>
                      <strong style="color:#2563eb;">3.</strong> Introdu această adresă de email pentru a primi codul unic
                    </div>
                  </td>
                </tr>
              </table>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;">
                <tr>
                  <td align="center" style="border-radius:9px;background-color:#2563eb;">
                    <a href="${safeOrigin}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:9px;">
                      Deschide spațiul de lucru &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:12px;line-height:1.5;color:#667085;word-break:break-all;">
                Sau accesează direct: <a href="${safeOrigin}" style="color:#2563eb;text-decoration:underline;">${safeOrigin}</a>
              </p>`,
      footerNote:
        "Acest email a fost trimis automat la crearea contului tău de către un administrator RediGSI.",
    }),
  };
}
