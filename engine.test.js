import test from "node:test";
import assert from "node:assert/strict";
import { initial, run } from "./engine.js";
import fs from "node:fs";
const s = initial(),
  admin = { name: "Teste", role: "admin" },
  counter = { name: "B", role: "caixa" },
  cook = { name: "C", role: "cozinha" },
  call = (op, data = {}, u = admin) => {
    let copy = structuredClone(s),
      r = run(copy, { op, rev: s.rev, key: crypto.randomUUID(), ...data }, u);
    Object.assign(s, copy);
    return r;
  },
  items = [{ id: 1, qty: 1, price: 2000 }],
  web = {
    name: "Teste",
    phone: "11999999999",
    type: "Retirada",
    method: "Pix",
    items,
  };
test("catálogo e arquivos", () => {
  assert.equal(s.products.length, 86);
  assert.equal(
    s.products.filter((p) => p.photo && fs.existsSync("public" + p.photo))
      .length,
    53,
  );
});
test("fechado e permissões", () => {
  assert.throws(() => call("order", web, null));
  assert.throws(() => call("open", { value: 0 }, cook));
  assert.throws(() => call("shop", {}, counter));
  assert.deepEqual(call("read", {}, null).orders, []);
});
test("estoque, reenvio e cancelamento", () => {
  call("shop", {
    shop: {
      ...s.shop,
      open: true,
      pickup: true,
      methods: ["Pix", "Dinheiro"],
      tables: ["A", "B"],
    },
  });
  call("stock", { id: 1, value: 1, reason: "Teste" });
  let b = { ...web, key: crypto.randomUUID() };
  assert.deepEqual(call("order", b, null), call("order", b, null));
  assert.throws(() => call("order", web, null));
  call("status", { id: 1, status: "Pronto" }, cook);
  call("status", { id: 1, status: "Cancelado", reason: "Teste" });
  assert.equal(s.products[0].stock, 1);
});
test("mesa, transferência, pagamento misto, caixas separados", () => {
  call("open", { value: 100 });
  call("open", { value: 0 }, counter);
  call("move", { value: 50, reason: "Teste" });
  call("order", { items, table: "A" });
  call("transfer", { id: 2, table: "B" });
  let b = { id: 3, discount: 100, extra: 0, pay: { Pix: 900, Dinheiro: 1000 } };
  call("pay", b);
  assert.throws(() => call("pay", b));
  call("close", { count: { Pix: 900, Dinheiro: 1150 } });
  assert.equal(s.cash[0].diff.Dinheiro, 0);
  assert.equal(s.cash[1].expected.Dinheiro, 0);
});
test("preço, disponibilidade e balcão", () => {
  call("stock", { id: 1, value: null, reason: "Teste" });
  call("product", {
    product: { ...s.products[0], price: 3000, active: false },
  });
  assert.throws(() => call("order", { items }));
  call("product", { product: { ...s.products[0], active: true } });
  assert.throws(() => call("order", { items }));
  let { id } = call(
    "order",
    { items: [{ ...items[0], price: 3000 }] },
    counter,
  );
  call("pay", { id, discount: 0, extra: 0, pay: { Pix: 3000 } }, counter);
  assert.equal(s.orders.at(-1).total, 3000);
});
import { execute, login } from "./management.js";
test("reimportação sem duplicação e acesso revogável", () => {
  let x = initial(),
    csv = fs.readFileSync("original.csv", "utf8");
  assert.deepEqual(
    execute(x, { op: "preview", csv, rev: 0 }, admin).changes,
    [],
  );
  x.products[0].price = 1;
  execute(x, { op: "import", csv, rev: 0, confirm: 0 }, admin);
  assert.equal(x.products.length, 86);
  assert.equal(x.products[0].price, 2000);
  let password = crypto.randomUUID(),
    header =
      "Bearer " + encodeURIComponent(JSON.stringify(["Teste B", password])),
    b = {
      op: "staff",
      name: "Teste B",
      role: "caixa",
      password,
      enabled: true,
    };
  execute(x, { ...b, rev: x.rev }, admin);
  assert.equal(login(x, header).role, "caixa");
  execute(x, { ...b, enabled: false, rev: x.rev }, admin);
  assert.throws(() => login(x, header));
});
test('histórico exige chave do pedido e omite telefone',()=>{let x=initial(),key=crypto.randomUUID();Object.assign(x.shop,{open:true,pickup:true,methods:['Pix']});run(x,{op:'order',key,...web},null);assert.equal(run(x,{op:'track',tokens:[crypto.randomUUID()]},null).orders.length,0);let a=run(x,{op:'track',tokens:[key]},null).orders[0];assert.equal(a.status,'Novo');assert.equal(a.phone,undefined)})
