import test from "node:test";
import assert from "node:assert/strict";
import { initial, run } from "./engine.js";
const owner = { name: "Testes", role: "admin" };
function fixture() {
  const state = initial();
  Object.assign(state.shop, {
    open: true,
    pickup: true,
    delivery: true,
    zones: { Centro: 400, "Vila Niwa": 1200 },
    methods: ["Dinheiro", "Pix"],
  });
  const items = [{ id: 1, qty: 1, price: state.products[0].price }];
  function call(data, user = owner) {
    const next = structuredClone(state);
    const result = run(
      next,
      { rev: state.rev, key: crypto.randomUUID(), ...structuredClone(data) },
      user,
    );
    Object.assign(state, next);
    return result;
  }
  return { state, items, call };
}
test("Venda imediata exige caixa aberto, total correto e operador autorizado. Reenvio não duplica saldo", () => {
  const { state, items, call } = fixture();
  const data = {
    op: "order",
    items,
    key: crypto.randomUUID(),
    counterPayment: "Pix",
    expected: items[0].price,
  };
  assert.throws(() => call(data));
  call({ op: "open", value: 0 });
  assert.throws(() => call({ ...data, expected: 1 }));
  assert.throws(() =>
    call(
      {
        ...data,
        type: "Retirada",
        phone: "11900000000",
        name: "Cliente",
        method: "Pix",
      },
      null,
    ),
  );
  assert.throws(() => call({ ...data, counterPayment: "Inexistente" }));
  const first = call(data);
  assert.deepEqual(first, call(data));
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].status, "Finalizado");
  assert.equal(state.cash[0].expected.Pix, data.expected);
  assert.throws(() =>
    call({
      op: "pay",
      id: first.id,
      pay: { Pix: data.expected },
      discount: 0,
      extra: 0,
    }),
  );
  call({ op: "close", count: { Dinheiro: 0, Pix: data.expected } });
  assert.equal(state.cash[0].diff.Pix, 0);
});
test("Entrega do PDV cobra o bairro da loja, recusa taxa antiga e preserva cliente e endereço", () => {
  const { state, items, call } = fixture();
  const data = {
    op: "order",
    items,
    type: "Entrega",
    name: "Cliente local",
    phone: "11900000000",
    address: "Rua de Teste, 2",
    zone: "Centro",
    fee: 400,
  };
  assert.throws(() => call({ ...data, fee: 0 }));
  assert.throws(() => call({ ...data, zone: "Ausente" }));
  call(data);
  assert.equal(state.orders[0].total, items[0].price + 400);
  assert.equal(state.clients[0].address, "Rua de Teste, 2 Centro");
});
test("Produto e saldo são salvos juntos. Edição antiga não apaga baixa feita por outro caixa", () => {
  const { state, call, items } = fixture();
  const p = state.products[0];
  call({
    op: "product",
    before: p,
    product: p,
    balance: 10,
    reason: "Contagem",
  });
  const before = structuredClone(state.products[0]);
  call({ op: "order", items });
  assert.throws(() =>
    call({
      op: "product",
      before,
      product: before,
      balance: 10,
      reason: "Contagem",
    }),
  );
  call({ op: "product", before, product: { ...before, price: 1200 } });
  assert.equal(state.products[0].stock, 9);
  assert.equal(state.orders[0].items[0].price, items[0].price);
});
test("Arquivamento preserva pedidos e impede venda. Só administrador restaura", () => {
  const { state, items, call } = fixture();
  call({ op: "order", items });
  const p = structuredClone(state.products[0]);
  const data = { op: "product", product: { ...p, archived: true } };
  const manager = { role: "gerente", name: "Gerente" };
  assert.throws(() => call(data, manager));
  call(data);
  assert.throws(() => call({ op: "order", items }));
  assert.equal(state.orders.length, 1);
  assert.equal(
    call({ op: "read" }, null).products.some((x) => x.id === p.id),
    false,
  );
  assert.throws(() => call({ op: "product", product: p }, manager));
  call({ op: "product", product: { ...p, archived: false } });
  call({ op: "order", items });
  assert.equal(state.orders.length, 2);
});

test("PDV divide o recebimento sem duplicar o caixa e mantém a entrega na produção", () => {
  const { state, call, items } = fixture();
  const expected = items[0].price + 400 - 100 + 50;
  const sale = {
    op: "order",
    items,
    type: "Entrega",
    name: "Teste",
    phone: "11999999999",
    zone: "Centro",
    address: "Rua 1",
    fee: 400,
    discount: 100,
    extra: 50,
    expected,
    key: crypto.randomUUID(),
    posPay: { Pix: 100, Dinheiro: expected - 100 },
  };
  assert.throws(() => call(sale));
  call({ op: "open", value: 0 });
  assert.throws(() => call({ ...sale, expected: 0 }));
  assert.throws(() => call({ ...sale, posPay: { Pix: 1 } }));
  assert.throws(() => call({ ...sale, posPay: { Outro: expected } }));
  assert.throws(() => call({ ...sale, table: "Mesa 1" }));
  assert.throws(() => call(sale, { name: owner.name, role: "garcom" }));
  const first = call(sale);
  assert.deepEqual(call(sale), first);
  assert.equal(state.cash[0].moves.length, 1);
  assert.equal(state.orders[0].status, "Aceito");
  assert.equal(state.orders[0].total, expected);
  assert.equal(state.cash[0].expected.Dinheiro, expected - 100);
  assert.equal(state.cash[0].expected.Pix, 100);
  assert.throws(() =>
    call({
      op: "pay",
      id: first.id,
      discount: 0,
      extra: 0,
      pay: { Pix: expected },
    }),
  );
});
