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
    let x = Error(
      e.message === "conflict"
        ? "Dados atualizados. Reabra a operação."
        : e.message === "denied"
          ? "Acesso inválido"
          : "Banco indisponível",
    );
    x.conflict = e.message === "conflict";
    throw x;
  }
  return r.json();
}
export async function remote(b, header) {
  // Consulta leve usada pela atualização automática: só a revisão atual.
  if (b.op === "rev") return sync("rev");
  if (b.op === "track") {
    check(Array.isArray(b.tokens) && b.tokens.length <= 50);
    return sync("track", { tokens: b.tokens });
  }
  // Gravação concorrente: relê e reaplica a operação sobre o estado novo.
  // A chave de idempotência e as validações do motor evitam duplicidade, e
  // operações que exigem a revisão da tela continuam sendo recusadas.
  for (let attempt = 1; ; attempt++)
    try {
      return await apply(b, header);
    } catch (e) {
      if (!e.conflict || attempt >= 5 || b.op === "setup") throw e;
      await new Promise((ok) => setTimeout(ok, 40 * attempt * Math.random()));
    }
}
async function apply(b, header) {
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
