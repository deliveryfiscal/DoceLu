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

test("Entrega pendente guarda o troco, inclui a taxa e não movimenta o caixa", () => {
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
  assert.equal(state.orders[0].paid, undefined);
  assert.equal(state.cash.length, 0);
  call("open", { value: 0 });
  call("pay", {
    id,
    discount: 0,
    extra: 0,
    pay: { Pix: price + 400 },
    changeFor: 0,
  });
  assert.equal(state.orders[0].changeFor, undefined);
  assert.equal(state.orders[0].method, "Pix");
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
