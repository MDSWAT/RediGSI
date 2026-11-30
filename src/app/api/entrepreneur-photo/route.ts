import { canEdit } from "@/lib/access";
import {
  AccessError,
  accessProfile,
  apiError,
  privateJSON,
  readJSON,
  rpcError,
  workspaceClient,
} from "@/lib/workspaceServer";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id || id.length > 200) throw new AccessError("Identificator invalid.", 400);
    const { data, error } = await (await workspaceClient()).rpc("redi_get_entrepreneur_photo", { p_id: id });
    if (error) throw rpcError(error);
    const headers = {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    };
    if (data.url) {
      return new Response(null, { status: 302, headers: { ...headers, Location: data.url } });
    }
    return new Response(Buffer.from(data.data, "base64"), {
      headers: { ...headers, "Content-Type": data.type },
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    if (!canEdit(await accessProfile())) throw new AccessError("Nu aveți drept de editare.");
    const body = await readJSON(request, 1_410_000);
    if (typeof body.id !== "string" || !body.id || body.id.length > 200 ||
        (body.url != null && typeof body.url !== "string") ||
        (body.data != null && typeof body.data !== "string") ||
        (body.type != null && typeof body.type !== "string"))
      throw new AccessError("Datele fotografiei sunt invalide.", 400);
    if (typeof body.url === "string") {
      let url: URL;
      try { url = new URL(body.url); } catch { throw new AccessError("URL invalid.", 400); }
      if (url.protocol !== "https:" || url.username || url.password)
        throw new AccessError("Folosiți un URL HTTPS fără date de autentificare.", 400);
    }
    const { data, error } = await (await workspaceClient()).rpc("redi_set_entrepreneur_photo", {
      p_id: body.id,
      p_url: body.url ?? null,
      p_base64: body.data ?? null,
      p_type: body.type ?? null,
    });
    if (error) throw rpcError(error);
    return privateJSON({ revision: data });
  } catch (error) {
    return apiError(error);
  }
}
