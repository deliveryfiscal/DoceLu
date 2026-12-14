// Sessões, limitação de tentativas e histórico/crescimento.
import test from "node:test";
import assert from "node:assert/strict";
import { initial, run, compact, nextId, KEEP_DAYS } from "./engine.js";
import { execute } from "./management.js";
import {
  access,
  authenticate,
  cookie,
  issue,
  memoryLimiter,
  readCookie,
  verify,
} from "./auth.js";

const admin = { name: "Teste admin", role: "admin" },
  uuid = () => crypto.randomUUID(),
  T = "TESTE VENDRA — NÃO PRODUZIR";
function staffState() {
  let s = initial();
  execute(
    s,
    {
      op: "staff",
      rev: 0,
      name: "Caixa T",
      role: "caixa",
      password: "senha-caixa-teste-1",
      enabled: true,
    },
    admin,
  );
  return s;
}

test("sessão assinada, expirável e revogável; senha não volta ao navegador", async () => {
  let s = staffState(),
    t = issue(s, { name: "Caixa T", role: "caixa" });
  assert.equal(t.includes("senha"), false);
  assert.deepEqual(verify(s, t), { name: "Caixa T", role: "caixa" });
  assert.equal(verify(s, t, Date.now() + 13 * 3600e3), null, "expira em 12 h");
  let [body, mac] = t.split("."),
    forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url")), n: "x" }),
    ).toString("base64url");
  assert.equal(verify(s, forged + "." + mac), null, "assinatura confere");
  // Troca de senha e desativação encerram sessões existentes.
  execute(
    s,
    {
      op: "staff",
      rev: s.rev,
      name: "Caixa T",
      role: "caixa",
      password: "outra-senha-teste-2",
      enabled: true,
    },
    admin,
  );
  assert.equal(verify(s, t), null);
  let t2 = issue(s, { name: "Caixa T", role: "caixa" });
  execute(
    s,
    { op: "staff", rev: s.rev, name: "Caixa T", role: "caixa", enabled: false },
    admin,
  );
  assert.equal(verify(s, t2), null);
  // Cookie protegido.
  let c = cookie(t2, true);
  for (let a of [
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    "Path=/api",
    "Max-Age=43200",
  ])
    assert.ok(c.includes(a), a);
  assert.ok(cookie("", true).includes("Max-Age=0"));
  assert.equal(readCookie("a=1; doce_session=" + t2 + "; b=2"), t2);
  // Sessão inválida não executa ações como anônimo.
  await assert.rejects(
    access(s, { op: "order" }, t2, "1.1.1.1", memoryLimiter),
    /Acesso expirado/,
  );
  assert.equal(
    (await access(s, { op: "read" }, t2, "1.1.1.1", memoryLimiter)).expired,
    true,
  );
});

test("limite de tentativas bloqueia após 5 erros por usuário e endereço", async () => {
  let s = staffState();
  execute(
    s,
    {
      op: "staff",
      rev: s.rev,
      name: "Caixa T",
      role: "caixa",
      password: "senha-caixa-teste-1",
      enabled: true,
    },
    admin,
  );
  let login = (password, ip = "10.0.0.1") =>
    access(
      s,
      { op: "login", name: "Caixa T", password },
      "",
      ip,
      memoryLimiter,
    );
  for (let i = 0; i < 5; i++)
    await assert.rejects(login("errada"), /Acesso inválido/);
  await assert.rejects(login("senha-caixa-teste-1"), /bloqueado/);
  // Outro endereço continua podendo entrar com a senha certa.
  let ok = await login("senha-caixa-teste-1", "10.0.0.2");
  assert.equal(verify(s, ok.cookie).role, "caixa");
  assert.throws(() => authenticate(s, "Caixa T", 123));
});

const day = 864e5;
function busy(days, perDay) {
  let s = initial(),
    now = Date.now();
  Object.assign(s.shop, {
    open: true,
    pickup: true,
    methods: ["Pix"],
  });
  let base = now - days * day;
  for (let d = 0; d < days; d++)
    for (let i = 0; i < perDay; i++) {
      let key = uuid(),
        r = run(
          s,
          {
            op: "order",
            key,
            name: T,
            phone: "11900000000",
            type: "Retirada",
            method: "Pix",
            items: [{ id: 1, qty: 1, price: 2000 }],
          },
          null,
        ),
        o = s.orders.find((x) => x.id === r.id),
        at = new Date(base + d * day + i * 60e3).toISOString();
      o.at = at;
      o.history[0].at = at;
      s.log.at(-1).at = at;
      s.keys.at(-1)[1] = at;
      o.key = key;
      if (i % 4) Object.assign(o, { status: "Finalizado", paid: at });
    }
  return s;
}

test("histórico: arquiva encerrados antigos sem perder números, rastreio nem andamento", () => {
  let s = busy(6, 10),
    before = s.orders.length,
    liveOld = s.orders.filter((o) => ["Novo", "Aceito"].includes(o.status)),
    next = nextId(s),
    a = compact(s);
  assert.ok(a.orders.length > 0);
  assert.equal(a.orders.length + s.orders.length, before);
  // Em andamento nunca sai do documento, mesmo antigo.
  for (let o of liveOld) assert.ok(s.orders.some((x) => x.id === o.id));
  // Arquivados: só encerrados e anteriores à janela.
  for (let x of a.orders) {
    assert.equal(x.status, "Finalizado");
    assert.ok(Date.now() - Date.parse(x.paid) > KEEP_DAYS * day);
    assert.equal(x.token, x.data.key);
    assert.equal(s.seen["Site/" + x.token], undefined);
  }
  // Pedido em andamento continua rastreável pela chave.
  assert.equal(
    run(s, { op: "track", tokens: [liveOld[0].key] }, null).orders[0].id,
    liveOld[0].id,
  );
  // Número do próximo pedido continua a sequência.
  let r = run(
    s,
    {
      op: "order",
      key: uuid(),
      name: T,
      phone: "11900000000",
      type: "Retirada",
      method: "Pix",
      items: [{ id: 1, qty: 1, price: 2000 }],
    },
    null,
  );
  assert.equal(r.id, next);
  assert.equal(compact(s), null, "segunda passada sem nada novo");
  // Auditoria preserva os 200 mais recentes no documento.
  assert.ok(s.log.length >= Math.min(200, before));
});

test("histórico de período no documento respeita perfil", () => {
  let s = busy(1, 4);
  let today = new Date().toLocaleDateString("sv-SE", {
      timeZone: "America/Sao_Paulo",
    }),
    from = new Date(Date.now() - 3 * day).toLocaleDateString("sv-SE", {
      timeZone: "America/Sao_Paulo",
    });
  let h = run(s, { op: "history", from, to: today }, admin);
  assert.equal(h.orders.length, 4);
  assert.ok(h.log.length > 0);
  let c = run(
    s,
    { op: "history", from, to: today },
    { name: "C", role: "caixa" },
  );
  assert.equal(c.log.length, 0);
  assert.throws(() =>
    run(s, { op: "history", from, to: today }, { name: "K", role: "cozinha" }),
  );
  assert.throws(() =>
    run(s, { op: "history", from: "2020-01-01", to: today }, admin),
  );
  assert.equal(
    run(s, { op: "history", phone: "11900000000" }, admin).orders.length,
    4,
  );
});
