// Regressões da auditoria de homologação.
import test from "node:test";
import assert from "node:assert/strict";
import { initial, run } from "./engine.js";
import { execute } from "./management.js";

const admin = { name: "Teste admin", role: "admin" },
  cook = { name: "Teste cozinha", role: "cozinha" },
  T = "TESTE VENDRA — NÃO PRODUZIR",
  uuid = () => crypto.randomUUID();
function store() {
  let x = initial();
  Object.assign(x.shop, {
    open: true,
    pickup: true,
    methods: ["Dinheiro", "Pix"],
    tables: ["Mesa 1", "Mesa 2"],
  });
  return x;
}
const web = (extra = {}) => ({
  op: "order",
  key: uuid(),
  name: T,
  phone: "11900000000",
  type: "Retirada",
  method: "Dinheiro",
  items: [{ id: 1, qty: 1, price: 2000 }],
  ...extra,
});
const call = (x, op, data, u = admin) =>
  run(x, { op, key: uuid(), rev: x.rev, ...data }, u);

test("operações do caixa e da cozinha não falham por pedido novo", () => {
  let x = store(),
    stale = x.rev;
  call(x, "open", { value: 0 });
  let { id } = run(x, web(), null);
  run(x, web(), null);
  run(x, { op: "status", key: uuid(), rev: stale, id, status: "Aceito" }, cook);
  // Pedido com forma de pagamento já entra no caixa ao ser lançado.
  assert.equal(x.orders[0].paid != null, true);
  assert.equal(x.cash[0].expected.Dinheiro, 4000);
  // Edição de cadastro continua protegida contra sobrescrita.
  assert.throws(
    () =>
      run(
        x,
        {
          op: "product",
          key: uuid(),
          rev: stale,
          product: x.products[0],
        },
        admin,
      ),
    /Dados atualizados/,
  );
});

test("textos longos e listas excessivas são recusados", () => {
  let x = store();
  assert.throws(() => run(x, web({ name: "x".repeat(81) }), null));
  assert.throws(() =>
    run(
      x,
      web({ items: [{ id: 1, qty: 1, price: 2000, note: "x".repeat(201) }] }),
      null,
    ),
  );
  assert.throws(() =>
    run(
      x,
      web({ items: Array(61).fill({ id: 1, qty: 1, price: 2000 }) }),
      null,
    ),
  );
  assert.throws(() =>
    run(x, web({ items: [{ id: 1, qty: 1000, price: 2000 }] }), null),
  );
  assert.equal(x.orders.length, 0);
});

test("cadastro de clientes sem perda nem duplicação", () => {
  let x = store();
  call(x, "client", { client: { name: T + " A", phone: "" } });
  call(x, "client", { client: { name: T + " B", phone: "" } });
  assert.equal(x.clients.length, 2);
  call(x, "client", { client: { name: T + " C", phone: "11911111111" } });
  call(x, "client", {
    old: "11911111111",
    client: { name: T + " C", phone: "11922222222" },
  });
  assert.deepEqual(
    x.clients.filter((c) => c.name === T + " C").map((c) => c.phone),
    ["11922222222"],
  );
  assert.throws(
    () =>
      call(x, "client", { client: { name: "Outro", phone: "11922222222" } }),
    /já cadastrado/,
  );
  call(x, "client", {
    edit: T + " A",
    client: { name: T + " A2", phone: "" },
  });
  assert.deepEqual(x.clients.map((c) => c.name).sort(), [
    T + " A2",
    T + " B",
    T + " C",
  ]);
});

test("cozinha vê a mesa e acompanha pedido pago no balcão", () => {
  let x = store();
  call(x, "open", { value: 0 });
  let mesa = call(x, "order", {
    items: [{ id: 1, qty: 1, price: 2000, note: "sem açúcar" }],
    table: "Mesa 2",
  });
  call(x, "order", {
    items: [{ id: 1, qty: 1, price: 2000 }],
    table: "Mesa 2",
  });
  let k = run(x, { op: "read" }, cook).orders.find((o) => o.id === mesa.id);
  assert.equal(k.table, "Mesa 2");
  assert.equal(k.items.length, 2);
  assert.equal(x.orders[0].history.length, 2);
  let { id } = call(x, "order", { items: [{ id: 1, qty: 1, price: 2000 }] });
  call(x, "pay", { id, discount: 0, extra: 0, pay: { Pix: 2000 } });
  let o = x.orders.find((o) => o.id === id);
  // Aceite automático: já nasce aceito.
  assert.equal(o.status, "Aceito");
  call(x, "status", { id, status: "Em preparo" }, cook);
  call(x, "status", { id, status: "Pronto" }, cook);
  // Cancelar exige motivo.
  assert.throws(() => call(x, "status", { id, status: "Cancelado" }));
  call(x, "status", { id, status: "Finalizado" }, cook);
  assert.throws(() => call(x, "status", { id, status: "Pronto" }, cook));
  assert.throws(() =>
    call(x, "pay", { id, discount: 0, extra: 0, pay: { Pix: 2000 } }),
  );
  // Pedido do site já chega recebido: pronto, é só finalizar.
  let w = run(x, web(), null);
  call(x, "status", { id: w.id, status: "Pronto" }, cook);
  assert.throws(() =>
    call(x, "pay", {
      id: w.id,
      discount: 0,
      extra: 0,
      pay: { Dinheiro: 2000 },
    }),
  );
  call(x, "status", { id: w.id, status: "Finalizado" }, cook);
  assert.equal(x.orders.find((o) => o.id === w.id).status, "Finalizado");
  // Balcão sem forma de pagamento: pronto é finalizado no recebimento.
  let c = call(x, "order", { items: [{ id: 1, qty: 1, price: 2000 }] });
  call(x, "status", { id: c.id, status: "Pronto" }, cook);
  call(x, "pay", { id: c.id, discount: 0, extra: 0, pay: { Dinheiro: 2000 } });
  assert.equal(x.orders.find((o) => o.id === c.id).status, "Finalizado");
  call(x, "pay", { id: mesa.id, discount: 0, extra: 0, pay: { Pix: 4000 } });
  assert.equal(x.orders.find((o) => o.id === mesa.id).status, "Finalizado");
  // Pedido não pago não pode ser finalizado sem recebimento.
  let n = call(x, "order", { items: [{ id: 1, qty: 1, price: 2000 }] });
  assert.throws(() =>
    call(x, "status", { id: n.id, status: "Finalizado" }, cook),
  );
});

test("configuração e produto com tipos inválidos são recusados", () => {
  let x = store();
  let bad = (shop) => () => call(x, "shop", { shop: { ...x.shop, ...shop } });
  assert.throws(bad({ open: "false" }));
  assert.throws(bad({ methods: ["Pix", "Pix"] }));
  assert.throws(bad({ methods: [7] }));
  assert.throws(bad({ tables: [""] }));
  assert.throws(bad({ zones: { Centro: -1 } }));
  assert.throws(bad({ zones: { Centro: 3.5 } }));
  assert.throws(bad({ name: "" }));
  call(x, "shop", {
    shop: { ...x.shop, delivery: true, zones: { Centro: 500 } },
  });
  let p = x.products[0];
  let badP = (q) => () => call(x, "product", { product: { ...p, ...q } });
  assert.throws(badP({ rank: null }));
  assert.throws(badP({ low: -1 }));
  assert.throws(badP({ active: "sim" }));
  assert.throws(badP({ price: -100 }));
  assert.throws(badP({ price: 10.5 }));
  assert.throws(badP({ name: "" }));
  assert.throws(badP({ desc: "x".repeat(1001) }));
  assert.throws(
    badP({
      groups: [
        { name: "G", min: 2, max: 2, options: [{ name: "A", price: 0 }] },
      ],
    }),
  );
  call(x, "product", { product: { ...p, price: 2150, desc: "Teste" } });
  assert.equal(x.products[0].price, 2150);
});

test("administrador não remove o próprio acesso", () => {
  let x = store();
  let owner = { name: "Dono", role: "admin" };
  execute(
    x,
    {
      op: "staff",
      rev: x.rev,
      name: "Dono",
      role: "admin",
      password: "senha-teste-123",
      enabled: true,
    },
    admin,
  );
  for (let change of [{ enabled: false }, { role: "caixa", enabled: true }])
    assert.throws(
      () =>
        execute(
          x,
          { op: "staff", rev: x.rev, name: "Dono", role: "admin", ...change },
          owner,
        ),
      /próprio acesso/,
    );
  execute(
    x,
    {
      op: "staff",
      rev: x.rev,
      name: "Dono",
      role: "admin",
      enabled: true,
      password: "nova-senha-teste-1",
    },
    owner,
  );
});

test("modo remoto reaplica após gravação concorrente sem duplicar", async () => {
  let state = store(),
    reads = 0,
    racing = true;
  process.env.SUPABASE_URL = "http://teste";
  process.env.DOCE_SYNC_SECRET = "x";
  globalThis.fetch = async (url, init) => {
    let { action, payload } = JSON.parse(init.body),
      reply = (status, body) => ({
        ok: status === 200,
        json: async () => structuredClone(body),
      });
    if (action === "read" || action === "menu") {
      reads++;
      let snapshot = structuredClone(state);
      // Simula outro pedido gravado entre a leitura e a gravação.
      if (racing) {
        racing = false;
        run(state, web(), null);
      }
      return reply(200, snapshot);
    }
    if (action === "write") {
      if (payload.rev !== state.rev) return reply(400, { message: "conflict" });
      state = payload.state;
      return reply(200, true);
    }
  };
  let { remote } = await import("./remote.js");
  let body = web();
  let r = await remote(body);
  assert.equal(reads, 2);
  assert.equal(state.orders.length, 2);
  assert.deepEqual(await remote(body), r);
  assert.equal(state.orders.length, 2);
  // Último item: o segundo comprador recebe estoque insuficiente, não conflito.
  state.products[0].stock = 1;
  state.products[0].block = true;
  let results = await Promise.allSettled([remote(web()), remote(web())]);
  assert.deepEqual(
    results.map((x) => x.status),
    ["fulfilled", "rejected"],
  );
  assert.match(results[1].reason.message, /Estoque insuficiente/);
  assert.equal(state.products[0].stock, 0);
});

// Os scripts da vitrine e do painel compartilham o escopo global do navegador.
// Uma função chamada history (ou outro nome nativo) substitui window.history
// e quebra a navegação da vitrine.
test("scripts públicos não sobrescrevem objetos nativos do navegador", async () => {
  const { readFileSync } = await import("node:fs");
  const native = new Set([
    "history",
    "location",
    "name",
    "status",
    "open",
    "close",
    "print",
    "top",
    "parent",
    "self",
    "event",
    "length",
    "origin",
    "screen",
    "navigator",
    "document",
    "stop",
    "find",
    "focus",
    "blur",
    "alert",
    "confirm",
    "prompt",
    "fetch",
    "frames",
    "opener",
    "closed",
    "scroll",
    "crypto",
    "performance",
    "localStorage",
    "sessionStorage",
  ]);
  for (const f of ["public/store.js", "public/shopping.js", "public/ui.js"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    const names = [
      ...src.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm),
    ].map((m) => m[1]);
    assert.deepEqual(
      names.filter((n) => native.has(n)),
      [],
      f,
    );
  }
});

// Vitrine e painel carregam os três scripts no mesmo escopo: uma função com o
// mesmo nome em dois arquivos substitui a outra em silêncio.
test("scripts públicos não repetem nomes de funções entre si", async () => {
  const { readFileSync } = await import("node:fs");
  const seen = {};
  for (const f of ["public/store.js", "public/shopping.js", "public/ui.js"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    for (const m of src.matchAll(
      /^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm,
    ))
      (seen[m[1]] ??= []).push(f);
  }
  assert.deepEqual(
    Object.entries(seen).filter(([, a]) => a.length > 1),
    [],
  );
});
