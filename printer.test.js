import test from "node:test";
import assert from "node:assert/strict";
import { execute } from "./management.js";
import { initial } from "./engine.js";
function fixture() {
  const state = initial(),
    station = crypto.randomUUID(),
    admin = { role: "admin", name: "Caixa" };
  Object.assign(state.shop, {
    open: true,
    pickup: true,
    methods: ["Pix"],
    autoAccept: true,
    tables: ["Mesa A"],
  });
  const items = [{ id: 1, qty: 1, price: state.products[0].price }];
  const call = (op, data = {}, user = admin) =>
    execute(
      state,
      { op, rev: state.rev, key: crypto.randomUUID(), station, ...data },
      user,
    );
  const cmd = (action, opts = {}, user) =>
    call("printer", { action, ...opts }, user);
  return { state, call, cmd, items };
}
test("Só pedidos novos vão para a estação, inclusive os aceitos automaticamente. Duas abas não imprimem duas vezes", () => {
  const { state, call, cmd, items } = fixture();
  const web = {
    type: "Retirada",
    name: "Cliente",
    phone: "11900000000",
    method: "Pix",
    items,
  };
  call("order", web, null);
  assert.throws(() => cmd("enable", {}, null));
  assert.throws(() => cmd("enable", {}, { role: "caixa" }));
  cmd("enable");
  const key = crypto.randomUUID();
  call("order", { ...web, key }, null);
  call("order", { ...web, key }, null);
  assert.equal(state.printer.queue.length, 1);
  const { job } = state.printer.queue[0];
  assert.equal(call("read", {}, null).printer, undefined);
  assert.equal(call("read", { station: "outro" }).printer.next, undefined);
  assert.throws(() => cmd("take", { job, station: crypto.randomUUID() }));
  const first = cmd("take", { job });
  assert.equal(first.order.id, 2);
  assert.equal(first.order.status, "Aceito");
  assert.equal(cmd("take", { job }).order, undefined);
  cmd("done", { job, claimed: first.claimed });
  assert.equal(state.printer.queue.length, 0);
  assert.throws(() => cmd("take", { job }));
});
test("Rodadas de mesa imprimem apenas itens novos. A recuperação não aceita confirmação antiga", () => {
  const { state, call, cmd, items } = fixture();
  cmd("enable");
  call("order", { table: "Mesa A", items });
  call("order", { table: "Mesa A", items });
  for (const { job, round } of [...state.printer.queue]) {
    const first = cmd("take", { job });
    assert.equal(first.order.items.length, 1);
    assert.equal(first.order.items[0].round, round);
    cmd("retry", { job, claimed: first.claimed });
    const second = cmd("take", { job });
    assert.throws(() => cmd("done", { job, claimed: first.claimed }));
    cmd("done", { job, claimed: second.claimed });
  }
  assert.equal(state.orders[0].items.length, 2);
});
test("Não imprime cancelamentos nem vendas imediatas e não imprime depois de desativar", () => {
  const { state, call, cmd, items } = fixture();
  cmd("enable");
  call("open", { value: 0 });
  call("order", {
    items,
    posPay: { Pix: items[0].price },
    expected: items[0].price,
    extra: 0,
    discount: 0,
  });
  assert.equal(state.printer.queue.length, 0);
  const { id } = call("order", { items });
  call("status", { id, status: "Cancelado", reason: "teste" });
  assert.equal(
    cmd("take", { job: state.printer.queue[0].job }).order,
    undefined,
  );
  assert.equal(state.printer.queue.length, 0);
  cmd("disable");
  call("order", { items });
  assert.equal(state.printer, undefined);
});
