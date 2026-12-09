// Sessões do painel e limitação de tentativas de entrada.
//
// A senha só trafega na entrada. O servidor devolve um cookie HttpOnly,
// Secure e SameSite=Strict com validade de 12 horas, assinado com HMAC.
// O cookie não fica acessível ao JavaScript da página. A cada requisição o
// operador é conferido no cadastro atual: desativar o acesso ou trocar a
// senha encerra as sessões existentes.
import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { check } from "./engine.js";

export const SESSION_HOURS = 12,
  COOKIE = "doce_session";
const local = randomBytes(32),
  digest = (x) => createHash("sha256").update(x).digest(),
  roots = () => JSON.parse(process.env.STAFF || "[]"),
  b64 = (x) => Buffer.from(x).toString("base64url"),
  secret = () =>
    digest(
      "doce-session:" +
        (process.env.SESSION_SECRET ||
          process.env.DOCE_SYNC_SECRET ||
          local.toString("hex")),
    ),
  sign = (x) => createHmac("sha256", secret()).update(x).digest("base64url");

// Versão da credencial: muda quando a senha muda.
function version(s, name) {
  let root = roots().find((x) => x.name === name);
  if (root)
    return digest("root:" + root.password)
      .toString("hex")
      .slice(0, 16);
  let u = s.staff?.find((x) => x.name === name && x.enabled);
  return u
    ? digest(u.salt + u.hash)
        .toString("hex")
        .slice(0, 16)
    : null;
}
function role(s, name) {
  return (
    roots().find((x) => x.name === name) ||
    s.staff?.find((x) => x.name === name && x.enabled)
  )?.role;
}

export function authenticate(s, name, pw) {
  check(typeof name === "string" && typeof pw === "string", "Acesso inválido");
  let root = roots().find((x) => x.name === name),
    u = s.staff?.find((x) => x.name === name);
  check(
    root
      ? root.password && timingSafeEqual(digest(pw), digest(root.password))
      : u?.enabled &&
          timingSafeEqual(
            scryptSync(pw, u.salt, 64),
            Buffer.from(u.hash, "hex"),
          ),
    "Acesso inválido",
  );
  return { name, role: (root || u).role };
}

export function issue(s, user, now = Date.now()) {
  let body = b64(
    JSON.stringify({
      n: user.name,
      v: version(s, user.name),
      e: now + SESSION_HOURS * 3600e3,
    }),
  );
  return body + "." + sign(body);
}

// Devolve o operador da sessão, ou null se ausente, adulterada, expirada,
// desativada ou com senha alterada.
export function verify(s, token, now = Date.now()) {
  if (typeof token !== "string" || token.length > 1000) return null;
  let [body, mac] = token.split(".");
  if (!body || !mac) return null;
  let a = Buffer.from(sign(body)),
    b = Buffer.from(mac);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let p;
  try {
    p = JSON.parse(Buffer.from(body, "base64url"));
  } catch {
    return null;
  }
  if (!(p.e > now) || !p.v || p.v !== version(s, p.n)) return null;
  return { name: p.n, role: role(s, p.n) };
}

export function cookie(token, secure) {
  return (
    COOKIE +
    "=" +
    (token || "") +
    "; Path=/api; HttpOnly; SameSite=Strict" +
    (secure ? "; Secure" : "") +
    "; Max-Age=" +
    (token ? SESSION_HOURS * 3600 : 0)
  );
}
export function readCookie(header = "") {
  for (let part of String(header).split(";")) {
    let [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return "";
}

// Limites por janela de 15 minutos, com bloqueio de 15 minutos:
// 5 erros por usuário e endereço, 30 por usuário e 30 por endereço.
export function attemptKeys(name, ip) {
  let n = String(name || "")
    .trim()
    .toLowerCase()
    .slice(0, 60);
  return [
    { k: "ui:" + n + "|" + ip, max: 5 },
    { k: "u:" + n, max: 30 },
    { k: "ip:" + ip, max: 30 },
  ];
}
export const WINDOW_MS = 15 * 60e3;

// Contador em memória: usado somente no servidor local de processo único.
// Na Vercel, o contador fica no banco (remote.js), compartilhado por todas
// as instâncias.
const memory = new Map();
export const memoryLimiter = {
  async check(keys, now = Date.now()) {
    let until = Math.max(0, ...keys.map((x) => memory.get(x.k)?.locked || 0));
    return until > now ? { locked: true, retry: until - now } : {};
  },
  async fail(keys, now = Date.now()) {
    for (let { k, max } of keys) {
      let a = memory.get(k);
      if (!a || now - a.first > WINDOW_MS) a = { fails: 0, first: now };
      a.fails++;
      if (a.fails >= max) a.locked = now + WINDOW_MS;
      memory.set(k, a);
    }
  },
  async ok(keys) {
    memory.delete(keys[0].k);
  },
};

// Entrada, saída e identificação do operador para qualquer modo de dados.
export async function access(s, b, token, ip, limiter) {
  if (b.op === "logout") return { user: null, result: {}, cookie: "" };
  if (b.op === "login") {
    let keys = attemptKeys(b.name, ip),
      lock = await limiter.check(keys);
    check(
      !lock.locked,
      "Acesso bloqueado por excesso de tentativas. Tente novamente em " +
        Math.max(1, Math.ceil((lock.retry || WINDOW_MS) / 60e3)) +
        " minutos.",
    );
    let user;
    try {
      user = authenticate(s, b.name, b.password);
    } catch (e) {
      await limiter.fail(keys);
      throw e;
    }
    await limiter.ok(keys);
    return { user, result: { ok: true }, cookie: issue(s, user) };
  }
  let user = token ? verify(s, token) : null;
  // Sessão do painel vencida ou revogada: nenhuma ação é executada como
  // anônima (um lançamento do PDV não pode virar pedido do site).
  check(!token || user || b.op === "read", "Acesso expirado. Entre novamente.");
  return { user, expired: !!token && !user };
}
