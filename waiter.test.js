// Garçom, rodadas de mesa, conta pedida, cancelamento de item e automações.
import test from "node:test";
import assert from "node:assert/strict";
import { initial, run, openNow, validWeek } from "./engine.js";

const g = { name: "Garçom T", role: "garcom" },
  k = { name: "Cozinha T", role: "cozinha" },
  c = { name: "Caixa T", role: "caixa" },
  uuid = () => crypto.randomUUID(),
  T = "TESTE VENDRA — NÃO PRODUZIR";
function state() {
  let s = initial();
  Object.assign(s.shop, {
    open: true,
    pickup: true,
    methods: ["Pix", "Cartão", "Dinheiro"],
    tables: ["Mesa 1", "Mesa 2"],
  });
  return s;
}
const item = (s, id, qty = 1) => ({
  id,
  qty,
  price: s.products.find((p) => p.id === id).price,
  options: s.products.find((p) => p.id === id).groups.map(() => []),
});
const launch = (s, u, table, items) =>
  run(s, { op: "order", key: uuid(), table, name: T, items }, u);

test("garçom lança rodadas; cozinha vê só o novo; garçom serve e recebe", () => {
  let s = state(),
    { id } = launch(s, g, "Mesa 1", [item(s, 25), item(s, 27, 2)]),
    o = s.orders.find((x) => x.id === id);
  assert.deepEqual(
    o.items.map((i) => [i.round, i.st]),
    [
      [1, "Novo"],
      [1, "Novo"],
    ],
  );
  run(s, { op: "status", key: uuid(), id, status: "Pronto" }, k);
  run(s, { op: "served", key: uuid(), id }, g);
  // Segunda rodada: só ela volta para a cozinha.
  launch(s, g, "Mesa 1", [item(s, 29)]);
  assert.equal(o.status, "Aceito");
  assert.deepEqual(
    o.items.map((i) => [i.round, i.st]),
    [
      [1, "Entregue"],
      [1, "Entregue"],
      [2, "Novo"],
    ],
  );
  assert.throws(
    () => run(s, { op: "served", key: uuid(), id }, g),
    /Nada pronto/,
  );
  // Conta pedida e recebimento no caixa do próprio garçom.
  run(s, { op: "bill", key: uuid(), id }, g);
  assert.ok(o.bill);
  launch(s, g, "Mesa 1", [item(s, 27)]);
  assert.equal(o.bill, undefined, "novo pedido reabre a conta");
  run(s, { op: "bill", key: uuid(), id }, g);
  run(s, { op: "open", key: uuid(), value: 0 }, g);
  run(
    s,
    {
      op: "pay",
      key: uuid(),
      id,
      discount: 0,
      extra: 0,
      pay: { Cartão: o.total },
    },
    g,
  );
  assert.equal(o.status, "Finalizado");
  assert.equal(s.cash.find((x) => x.who === g.name).expected.Cartão, o.total);
});

test("garçom não cancela pedido nem item já na cozinha; caixa pode", () => {
  let s = state(),
    p = s.products.find((x) => x.id === 25);
  p.stock = 5;
  let { id } = launch(s, g, "Mesa 2", [item(s, 25, 2), item(s, 27)]),
    o = s.orders.find((x) => x.id === id);
  assert.equal(p.stock, 3);
  assert.throws(
    () =>
      run(
        s,
        { op: "status", key: uuid(), id, status: "Cancelado", reason: "x" },
        g,
      ),
    /Confira a situação/,
  );
  // Antes de a cozinha aceitar: garçom cancela o item, estoque volta.
  run(
    s,
    {
      op: "void",
      key: uuid(),
      id,
      index: 0,
      name: o.items[0].name,
      reason: "Cliente desistiu TESTE",
    },
    g,
  );
  assert.equal(p.stock, 5);
  assert.equal(o.items.length, 1);
  assert.match(s.log.at(-1).reason, /Cliente desistiu TESTE · 2 × /);
  run(s, { op: "status", key: uuid(), id, status: "Em preparo" }, k);
  assert.throws(
    () =>
      run(
        s,
        {
          op: "void",
          key: uuid(),
          id,
          index: 0,
          name: o.items[0].name,
          reason: "x",
        },
        g,
      ),
    /Item já está na cozinha/,
  );
  // Índice desatualizado (outra pessoa mexeu na conta) é recusado.
  assert.throws(
    () =>
      run(
        s,
        { op: "void", key: uuid(), id, index: 0, name: "Outro", reason: "x" },
        c,
      ),
    /Dados atualizados/,
  );
  run(
    s,
    {
      op: "void",
      key: uuid(),
      id,
      index: 0,
      name: o.items[0].name,
      reason: "Erro de lançamento TESTE",
    },
    c,
  );
  assert.equal(o.status, "Cancelado", "conta sem itens é cancelada");
  // Garçom não vê clientes nem cadastra.
  assert.deepEqual(run(s, { op: "read" }, g).clients, []);
  assert.throws(() =>
    run(s, { op: "client", key: uuid(), client: { name: "X" } }, g),
  );
});

test("abertura automática pelos horários de São Paulo", () => {
  let shop = {
    open: false,
    auto: true,
    week: ["", "08:00-12:00, 14:00-18:00", "", "", "", "", "09:00-13:00"],
  };
  // 2026-12-07 é segunda-feira. 10:00 em São Paulo = 13:00 UTC.
  assert.equal(openNow(shop, Date.parse("2026-12-07T13:00:00Z")), true);
  assert.equal(openNow(shop, Date.parse("2026-12-07T16:00:00Z")), false);
  assert.equal(openNow(shop, Date.parse("2026-12-07T18:30:00Z")), true);
  assert.equal(openNow(shop, Date.parse("2026-12-08T13:00:00Z")), false);
  assert.equal(openNow(shop, Date.parse("2026-12-12T12:59:00Z")), true);
  assert.equal(openNow({ ...shop, auto: false, open: true }), true);
  let s = state();
  run(
    s,
    {
      op: "shop",
      key: uuid(),
      rev: s.rev,
      // Abre só amanhã: a loja está fechada agora.
      shop: { ...s.shop, ...shop, week: onlyTomorrow() },
    },
    { name: "Ger", role: "gerente" },
  );
  assert.equal(run(s, { op: "read" }).shop.open, false);
  assert.throws(
    () =>
      run(s, {
        op: "order",
        key: uuid(),
        type: "Retirada",
        method: "Pix",
        name: T,
        phone: "11900000000",
        items: [item(s, 25)],
      }),
    /Atendimento indisponível/,
  );
  assert.throws(
    () =>
      run(
        s,
        {
          op: "shop",
          key: uuid(),
          rev: s.rev,
          shop: { ...s.shop, week: ["8h", "", "", "", "", "", ""] },
        },
        { name: "Ger", role: "gerente" },
      ),
    /Confira os horários/,
  );
  assert.throws(
    () =>
      run(
        s,
        {
          op: "shop",
          key: uuid(),
          rev: s.rev,
          shop: { ...s.shop, auto: true, week: Array(7).fill("") },
        },
        { name: "Ger", role: "gerente" },
      ),
    /ao menos um horário/,
  );
});

test("aceite automático de pedidos do site", () => {
  let s = state();
  s.shop.autoAccept = true;
  let { id } = run(s, {
    op: "order",
    key: uuid(),
    type: "Retirada",
    method: "Pix",
    name: T,
    phone: "11900000000",
    items: [item(s, 25)],
  });
  assert.equal(s.orders.find((x) => x.id === id).status, "Aceito");
});

test("edição de produto e loja não é recusada por pedidos chegando", () => {
  let s = state(),
    m = { name: "Ger", role: "gerente" },
    before = structuredClone(s.products.find((x) => x.id === 25)),
    shop = run(s, { op: "read" }, m).shop;
  // Pedidos mudam a revisão geral do sistema.
  launch(s, g, "Mesa 1", [item(s, 25)]);
  run(
    s,
    {
      op: "product",
      key: uuid(),
      rev: 0,
      before,
      product: { ...before, price: before.price + 100 },
    },
    m,
  );
  assert.equal(s.products.find((x) => x.id === 25).price, before.price + 100);
  // Outra pessoa alterou o mesmo produto: a edição antiga é recusada.
  assert.throws(
    () =>
      run(
        s,
        {
          op: "product",
          key: uuid(),
          rev: 0,
          before,
          product: { ...before, name: "X" },
        },
        m,
      ),
    /Dados atualizados/,
  );
  run(
    s,
    {
      op: "shop",
      key: uuid(),
      rev: 0,
      before: shop,
      shop: { ...shop, phone: "1" },
    },
    m,
  );
  assert.equal(s.shop.phone, "1");
  assert.throws(
    () =>
      run(
        s,
        {
          op: "shop",
          key: uuid(),
          rev: 0,
          before: shop,
          shop: { ...shop, phone: "2" },
        },
        m,
      ),
    /Dados atualizados/,
  );
  // Pausar com um toque.
  run(s, { op: "avail", key: uuid(), id: 25, active: false }, m);
  assert.equal(s.products.find((x) => x.id === 25).active, false);
  assert.throws(() =>
    run(s, { op: "avail", key: uuid(), id: 25, active: true }, g),
  );
});

function onlyTomorrow() {
  let d = new Date(Date.now() + 864e5).toLocaleDateString("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
    }),
    w = Array(7).fill("");
  w[["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(d)] =
    "00:00-24:00";
  return w;
}

test("horários inválidos são recusados com mensagem clara", () => {
  for (let bad of ["18:00-02:00", "25:00-26:00", "08:00-08:00", "8h-18h"]) {
    let s = state();
    assert.throws(
      () =>
        run(
          s,
          {
            op: "shop",
            key: uuid(),
            rev: s.rev,
            shop: { ...s.shop, auto: true, week: Array(7).fill(bad) },
          },
          { name: "Ger", role: "gerente" },
        ),
      (e) => e.expose && /Confira os horários/.test(e.message),
    );
  }
  assert.ok(validWeek("08:00-12:00, 14:00-24:00"));
});

test("agendamento só dentro do horário de funcionamento", () => {
  let s = state();
  run(
    s,
    {
      op: "shop",
      key: uuid(),
      rev: s.rev,
      shop: { ...s.shop, auto: true, schedule: true, week: onlyTomorrow() },
    },
    { name: "Ger", role: "gerente" },
  );
  let base = {
    op: "order",
    type: "Retirada",
    method: "Pix",
    name: T,
    phone: "11900000000",
    items: [item(s, 25)],
  };
  // Daqui a 2 dias (fechado) é recusado; amanhã ao meio-dia é aceito.
  let tomorrow = new Date(Date.now() + 864e5).toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  });
  assert.throws(
    () =>
      run(s, {
        ...base,
        key: uuid(),
        when: new Date(Date.now() + 2.5 * 864e5).toISOString(),
      }),
    /fechada nesse horário/,
  );
  let r = run(s, {
    ...base,
    key: uuid(),
    when: tomorrow + "T12:00:00-03:00",
  });
  assert.ok(r.id);
});

test("pagamento de total zero, desconto excessivo e transferência por item", () => {
  let s = state(),
    adm = { name: "Ger", role: "gerente" };
  run(s, { op: "open", key: uuid(), value: 0 }, adm);
  let { id } = run(
    s,
    { op: "order", key: uuid(), table: "Mesa 1", items: [item(s, 25)] },
    adm,
  );
  let o = s.orders.find((x) => x.id === id);
  assert.throws(
    () =>
      run(
        structuredClone(s),
        {
          op: "pay",
          key: uuid(),
          id,
          discount: o.total + 1,
          extra: 0,
          pay: {},
        },
        adm,
      ),
    /desconto/,
  );
  // Transferência não depende da revisão da tela, mas confere o item.
  run(
    s,
    { op: "order", key: uuid(), table: "Mesa 1", items: [item(s, 75)] },
    adm,
  );
  assert.throws(
    () =>
      run(
        s,
        {
          op: "transfer",
          key: uuid(),
          id,
          table: "Mesa 2",
          index: 0,
          name: "X",
        },
        adm,
      ),
    /Dados atualizados/,
  );
  run(
    s,
    {
      op: "transfer",
      key: uuid(),
      id,
      table: "Mesa 2",
      index: 1,
      name: o.items[1].name,
      rev: -1,
    },
    adm,
  );
  assert.equal(o.items.length, 1);
  run(
    s,
    { op: "pay", key: uuid(), id, discount: o.total, extra: 0, pay: {} },
    adm,
  );
  assert.equal(o.status, "Finalizado");
});

test("garçom não consulta clientes por telefone nem vê contato dos pedidos", () => {
  let s = state();
  run(s, {
    op: "order",
    key: uuid(),
    type: "Retirada",
    method: "Pix",
    name: T,
    phone: "11900000000",
    items: [item(s, 25)],
  });
  let g = { name: "Gar", role: "garcom" };
  assert.throws(
    () => run(s, { op: "history", phone: "11900000000" }, g),
    /Acesso/,
  );
  let r = run(s, { op: "read" }, g);
  assert.equal(r.orders[0].phone, undefined);
  assert.equal(r.orders[0].address, undefined);
  assert.equal(
    run(s, { op: "read" }, { name: "Cx", role: "caixa" }).orders[0].phone,
    "11900000000",
  );
});

test("observação do pedido chega à cozinha", () => {
  let s = state();
  run(s, {
    op: "order",
    key: uuid(),
    type: "Retirada",
    method: "Pix",
    name: T,
    phone: "11900000000",
    note: "Sem açúcar",
    items: [item(s, 25)],
  });
  assert.equal(
    run(s, { op: "read" }, { name: "Coz", role: "cozinha" }).orders[0].note,
    "Sem açúcar",
  );
  assert.throws(
    () =>
      run(s, {
        op: "order",
        key: uuid(),
        type: "Retirada",
        method: "Pix",
        name: T,
        phone: "11900000000",
        note: "x".repeat(201),
        items: [item(s, 25)],
      }),
    /Observação muito longa/,
  );
});
