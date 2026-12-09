import { randomUUID } from "node:crypto";
import { check, compact } from "./engine.js";
import { execute } from "./management.js";
import { access, issue } from "./auth.js";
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
// Contador de tentativas no banco, compartilhado por todas as instâncias.
export const dbLimiter = {
  check: (keys) => sync("login_check", { keys: keys.map((x) => x.k) }),
  fail: (keys) => sync("login_fail", { keys }),
  ok: (keys) => sync("login_ok", { keys: [keys[0].k] }),
};
// Retorna { result, cookie? }. cookie "" apaga a sessão.
export async function remote(b, token = "", ip = "") {
  // Consulta leve usada pela atualização automática: só a revisão atual.
  if (b.op === "rev") return { result: await sync("rev") };
  if (b.op === "track") {
    check(Array.isArray(b.tokens) && b.tokens.length <= 50);
    return { result: await sync("track", { tokens: b.tokens }) };
  }
  // Gravação concorrente: relê e reaplica a operação sobre o estado novo.
  // A chave de idempotência e as validações do motor evitam duplicidade, e
  // operações que exigem a revisão da tela continuam sendo recusadas.
  // Limite por tempo (8 s), não por tentativas: em picos com vários
  // operadores, a operação espera a vez em vez de falhar.
  const start = Date.now();
  for (let attempt = 1; ; attempt++)
    try {
      return await apply(b, token, ip);
    } catch (e) {
      if (!e.conflict || Date.now() - start > 8000 || b.op === "setup") throw e;
      await new Promise((ok) =>
        setTimeout(ok, Math.random() * Math.min(1500, 40 * 2 ** attempt)),
      );
    }
}
async function apply(b, token, ip) {
  const s = await sync(!token && b.op === "read" ? "menu" : "read"),
    rev = s.rev,
    a = await access(s, b, token, ip, dbLimiter);
  if ("result" in a) return a;
  const u = a.user;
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
    let name = b.name.trim();
    execute(
      s,
      {
        op: "staff",
        rev,
        name,
        password: b.password,
        role: "admin",
        enabled: true,
      },
      { name: "Configuração inicial", role: "admin" },
    );
    await sync("setup", { state: s, rev, code: b.code });
    return {
      result: { ok: true },
      cookie: issue(s, { name, role: "admin" }),
    };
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
    return { result: { url: "/api?image=" + id } };
  }
  let result = execute(s, b, u);
  if (b.op === "read" && a.expired) result.expired = true;
  if (b.op === "history") result = await history(result, b, u);
  if (s.rev !== rev)
    await sync("write", { state: s, rev, archive: compact(s) });
  return { result };
}
// Junta o histórico arquivado ao que ainda está no documento de operação.
async function history(hot, b, u) {
  let manager = ["admin", "gerente"].includes(u.role),
    old = await sync(
      "history",
      hot.phone
        ? { phone: hot.phone }
        : {
            from: hot.from,
            to: hot.to,
            cash: manager ? "*" : u.name,
            log: manager,
          },
    ),
    ids = new Set(hot.orders.map((o) => o.id));
  return {
    ...hot,
    orders: [...old.orders.filter((o) => !ids.has(o.id)), ...hot.orders].sort(
      (x, y) => x.id - y.id,
    ),
    cash: [...old.cash, ...hot.cash],
    log: [...old.log, ...hot.log],
  };
}
