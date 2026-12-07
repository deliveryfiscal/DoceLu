import { randomUUID } from "node:crypto";
import { check } from "./engine.js";
import { execute, login } from "./management.js";
export async function sync(action, payload = {}) {
  const r = await fetch(process.env.SUPABASE_URL + "/rest/v1/rpc/doce_sync", {
    method: "POST",
    headers: {
      apikey: process.env.SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      secret: process.env.DOCE_SYNC_SECRET,
      action,
      payload,
    }),
  });
  if (!r.ok) {
    let e = await r.json().catch(() => ({}));
    throw Error(
      e.message === "conflict"
        ? "Dados atualizados. Reabra a operação."
        : e.message === "denied"
          ? "Acesso inválido"
          : "Banco indisponível",
    );
  }
  return r.json();
}
export async function remote(b, header) {
  if (b.op === "track") {
    check(Array.isArray(b.tokens) && b.tokens.length <= 50);
    return sync("track", { tokens: b.tokens });
  }
  const s = await sync(!header && b.op === "read" ? "menu" : "read"),
    rev = s.rev,
    u = login(s, header);
  if (b.op === "setup") {
    check(
      !s.staff?.length &&
        typeof b.code === "string" &&
        b.code.length === 48 &&
        typeof b.password === "string" &&
        b.password.length >= 12 &&
        typeof b.name === "string" &&
        b.name.trim(),
      "Confira código, usuário e senha",
    );
    execute(
      s,
      {
        op: "staff",
        rev,
        name: b.name.trim(),
        password: b.password,
        role: "admin",
        enabled: true,
      },
      { name: "Configuração inicial", role: "admin" },
    );
    await sync("setup", { state: s, rev, code: b.code });
    return { ok: true };
  }
  if (b.op === "upload") {
    check(["admin", "gerente"].includes(u?.role));
    const bytes = Buffer.from(b.image, "base64");
    check(
      bytes.length < 1300000 &&
        bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.toString("ascii", 8, 12) === "WEBP",
    );
    let id = randomUUID();
    await sync("photo", { id, image: bytes.toString("base64") });
    return { url: "/api?image=" + id };
  }
  const result = execute(s, b, u);
  if (s.rev !== rev) await sync("write", { state: s, rev });
  return result;
}
