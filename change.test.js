import test from "node:test";
import assert from "node:assert/strict";
import { initial, run } from "./engine.js";

function store() {
  const state = initial();
  Object.assign(state.shop, {
    methods: ["Pix", "Dinheiro"],
    tables: ["Mesa 1"],
    delivery: true,
    zones: { Centro: 400 },
  });
  const user = { name: "Teste", role: "admin" };
  function call(op, data = {}) {
    const draft = structuredClone(state);
    const result = run(
      draft,
      { op, key: crypto.randomUUID(), rev: state.rev, ...data },
      user,
    );
    Object.assign(state, draft);
    return result;
  }
  const items = [{ id: 1, qty: 1, price: state.products[0].price }];
  return { state, call, items, price: items[0].price };
}

test("Entrega com forma definida entra recebida, guarda o troco e estorna ao cancelar", () => {
  const { state, call, items, price } = store();
  const delivery = {
    items,
    type: "Entrega",
    address: "Rua 1",
    name: "Teste",
    phone: "11900000000",
    zone: "Centro",
    fee: 400,
    posMethod: "Dinheiro",
    changeFor: price + 500,
  };
  assert.throws(() => call("order", { ...delivery, changeFor: price + 300 }));
  assert.throws(() => call("order", { ...delivery, posMethod: "Pix" }));
  assert.throws(() => call("order", { ...delivery, posMethod: "" }));
  const { id } = call("order", delivery);
  assert.equal(state.orders[0].changeFor, price + 500);
  assert.ok(state.orders[0].paid);
  // Caixa fechado abre sozinho, sem troco inicial, já com o recebimento.
  assert.equal(state.cash.length, 1);
  assert.equal(state.cash[0].expected.Dinheiro, price + 400);
  assert.throws(() =>
    call("pay", { id, discount: 0, extra: 0, pay: { Pix: price + 400 } }),
  );
  assert.throws(() => call("status", { id, status: "Cancelado" }));
  call("status", { id, status: "Cancelado", reason: "Teste" });
  assert.equal(state.orders[0].paid, undefined);
  assert.equal(state.cash[0].expected.Dinheiro, 0);
  assert.equal(state.cash[0].moves.at(-1).refund, true);
});

test("Pagamento dividido calcula troco apenas em dinheiro sem somar troco ao caixa", () => {
  const { state, call, items, price } = store();
  call("open", { value: 0 });
  const data = {
    items,
    posPay: { Dinheiro: 500, Pix: price - 500 },
    expected: price,
    discount: 0,
    extra: 0,
  };
  assert.throws(() => call("order", { ...data, changeFor: 499 }));
  call("order", { ...data, changeFor: 1000 });
  assert.equal(state.orders[0].changeFor, 1000);
  assert.equal(state.cash[0].expected.Dinheiro, 500);
  assert.equal(state.cash[0].expected.Pix, price - 500);
});

test("Troco na mesa considera também as rodadas anteriores", () => {
  const { state, call, items, price } = store();
  const data = {
    items,
    table: "Mesa 1",
    posMethod: "Dinheiro",
    changeFor: price + 100,
  };
  call("order", data);
  assert.throws(() => call("order", data));
  call("order", { ...data, changeFor: price * 2 + 100 });
  assert.equal(state.orders[0].total, price * 2);
});

test("Pedido do site entra recebido no caixa da gerência e item cancelado é estornado", () => {
  const { state, call, items, price } = store();
  state.shop.open = true;
  state.shop.pickup = true;
  state.staff = [{ name: "Dona", role: "admin", enabled: true }];
  const site = (extra = {}) =>
    run(
      state,
      {
        op: "order",
        key: crypto.randomUUID(),
        name: "TESTE VENDRA — NÃO PRODUZIR",
        phone: "11900000000",
        type: "Retirada",
        method: "Pix",
        items: [...items, ...items],
        ...extra,
      },
      null,
    );
  const { id } = site();
  const order = state.orders.find((o) => o.id === id);
  assert.ok(order.paid);
  assert.equal(state.cash.length, 1);
  assert.equal(state.cash[0].who, "Dona");
  assert.equal(state.cash[0].expected.Pix, price * 2);
  // Segundo pedido vai para o mesmo caixa aberto.
  site();
  assert.equal(state.cash.length, 1);
  assert.equal(state.cash[0].expected.Pix, price * 4);
  // Caixa cancela um item do pedido pago: valor volta do caixa.
  run(
    state,
    {
      op: "void",
      key: crypto.randomUUID(),
      rev: state.rev,
      id,
      index: 0,
      name: order.items[0].name,
      reason: "Teste",
    },
    { name: "Dona", role: "admin" },
  );
  assert.equal(order.total, price);
  assert.equal(order.pay.Pix, price);
  assert.equal(state.cash[0].expected.Pix, price * 3);
  // Mesa não é recebida automaticamente.
  call("order", { items, table: "Mesa 1" });
  assert.equal(state.orders.at(-1).paid, undefined);
});

test("Crediário: só no PDV com cliente, fica a receber e é quitado depois", () => {
  const { state, call, items, price } = store();
  const base = { items, name: "Cliente Fiado", phone: "11 98888-1234" };
  assert.throws(() => call("order", { items, credit: true }));
  assert.throws(() =>
    call("order", { ...base, credit: true, posMethod: "Pix" }),
  );
  assert.throws(() =>
    call("order", { ...base, credit: true, table: "Mesa 1" }),
  );
  // Site não pode usar crediário.
  state.shop.open = true;
  state.shop.pickup = true;
  assert.throws(() =>
    run(
      state,
      {
        op: "order",
        key: crypto.randomUUID(),
        ...base,
        type: "Retirada",
        method: "Pix",
        credit: true,
      },
      null,
    ),
  );
  const { id } = call("order", { ...base, credit: true, done: true });
  const o = state.orders.find((x) => x.id === id);
  assert.equal(o.method, "Crediário");
  assert.equal(o.status, "Finalizado");
  assert.equal(o.paid, undefined);
  assert.equal(state.cash.length, 0);
  // Pedido em produção no crediário pode ser finalizado sem pagamento.
  const second = call("order", { ...base, credit: true });
  call("status", { id: second.id, status: "Finalizado" });
  // Quitação.
  call("open", { value: 0 });
  call("pay", { id, discount: 0, extra: 0, pay: { Pix: price } });
  assert.ok(state.orders.find((x) => x.id === id).paid);
  assert.equal(state.cash[0].expected.Pix, price);
  // Histórico do cliente acha pelo telefone com ou sem formatação.
  const h = call("history", { phone: "11988881234" });
  assert.equal(h.orders.length, 2);
});

test("Pedido do site é aceito automaticamente, salvo se a loja desligar", () => {
  const { state, items } = store();
  Object.assign(state.shop, { open: true, pickup: true });
  const site = () =>
    run(
      state,
      {
        op: "order",
        key: crypto.randomUUID(),
        name: "TESTE VENDRA — NÃO PRODUZIR",
        phone: "11900000000",
        type: "Retirada",
        method: "Pix",
        items,
      },
      null,
    );
  site();
  assert.equal(state.orders.at(-1).status, "Aceito");
  state.shop.autoAccept = false;
  site();
  assert.equal(state.orders.at(-1).status, "Novo");
});
