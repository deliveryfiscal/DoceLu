import catalog from "./catalog.json" with { type: "json" };
export const initial = () => ({
  products: structuredClone(catalog),
  shop: {
    name: "Doce Lu Bistrô",
    logo: "/logo.jpg",
    address:
      "Prefeito Carlos José Carlson, 200, Centro, Rio Grande da Serra - SP",
    phone: "",
    hours: "",
    message: "",
    open: false,
    schedule: false,
    pickup: false,
    delivery: false,
    zones: {},
    methods: [],
    tables: [],
  },
  orders: [],
  clients: [],
  cash: [],
  log: [],
  seen: {},
  rev: 0,
});
export function check(x, m = "Confira os dados") {
  if (!x) throw Error(m);
}
const num = (x) => {
    check(Number.isSafeInteger(x) && x >= 0 && x < 1e9);
    return x;
  },
  sum = (a) => a.reduce((s, x) => s + x, 0);
export function run(s, b, user) {
  let { op, id } = b,
    role = user?.role,
    who = user?.name || "Site",
    manager = ["admin", "gerente"].includes(role),
    sell = manager || role === "caixa",
    cook = sell || role === "cozinha",
    shop = s.shop,
    at = new Date().toISOString(),
    cash = s.cash.find((x) => x.who === who && !x.closed),
    o = s.orders.find((x) => x.id === id),
    out = {};
  if (op === "track") {
    check(Array.isArray(b.tokens) && b.tokens.length <= 50);
    return {
      orders: b.tokens.flatMap((t) => {
        if (typeof t !== "string" || !/^[a-f0-9-]{36}$/.test(t)) return [];
        let x = s.orders.find(
          (o) => o.id === s.seen["Site/" + t]?.id && o.who === "Site",
        );
        return x
          ? [
              {
                id: x.id,
                status: x.status,
                total: x.total,
                type: x.type,
                at: x.at,
              },
            ]
          : [];
      }),
    };
  }
  if (op === "read")
    return {
      shop,
      rev: s.rev,
      role,
      who,
      products: s.products
        .filter((p) => sell || p.web)
        .map((p) =>
          sell
            ? p
            : {
                ...p,
                stock: undefined,
                active: p.active && !(p.block && p.stock === 0),
              },
        ),
      orders: cook
        ? s.orders.map((x) =>
            sell
              ? x
              : (({ id, at, name, type, items, status }) => ({
                  id,
                  at,
                  name,
                  type,
                  items,
                  status,
                }))(x),
          )
        : [],
      cash: manager ? s.cash : sell ? s.cash.filter((x) => x.who === who) : [],
      clients: sell ? s.clients : [],
      log: manager ? s.log.slice(-500) : [],
    };
  check(/^[a-f0-9-]{36}$/.test(b.key));
  let key = who + "/" + b.key;
  if (s.seen[key]) return s.seen[key];
  check(
    op === "order" || b.rev === s.rev,
    "Dados atualizados. Reabra a operação.",
  );
  let stock = (p, q) => {
    if (p.stock != null) {
      p.stock += q;
      check(!p.block || p.stock >= 0, "Estoque insuficiente: " + p.name);
    }
  };
  let total = (x) =>
    sum(x.items.map((i) => i.qty * i.price)) + x.fee + x.extra - x.discount;
  switch (op) {
    case "shop":
      check(manager);
      check(Array.isArray(b.shop.methods) && Array.isArray(b.shop.tables));
      Object.values(b.shop.zones).forEach(num);
      check(
        s.orders.every(
          (x) =>
            !x.table ||
            ["Cancelado", "Finalizado", "Transferido"].includes(x.status) ||
            b.shop.tables.includes(x.table),
        ),
      );
      s.shop = b.shop;
      break;
    case "product": {
      check(manager);
      let p = b.product;
      num(p.price);
      check(p.name && p.cat && Array.isArray(p.groups));
      for (let g of p.groups) {
        check(num(g.min) <= num(g.max));
        g.options.forEach((v) => num(v.price));
      }
      let old = s.products.find((x) => x.id === p.id);
      if (old) Object.assign(old, { ...p, stock: old.stock });
      else
        s.products.push({
          ...p,
          id: Math.max(...s.products.map((x) => x.id)) + 1,
          stock: null,
        });
      break;
    }
    case "stock": {
      check(manager && b.reason);
      let p = s.products.find((x) => x.id === id);
      p.stock = b.value === null ? null : num(b.value);
      break;
    }
    case "client":
      check(sell && b.client.name);
      s.clients = s.clients.filter((x) => x.phone !== b.client.phone);
      s.clients.push(b.client);
      break;
    case "open":
      check(sell && !cash);
      s.cash.push({ who, at, expected: { Dinheiro: num(b.value) }, moves: [] });
      break;
    case "move":
      check(sell && cash && b.reason);
      cash.expected.Dinheiro += (b.withdraw ? -1 : 1) * num(b.value);
      check(cash.expected.Dinheiro >= 0);
      cash.moves.push({ ...b, at });
      break;
    case "close":
      check(sell && cash);
      cash.diff = Object.fromEntries(
        Object.entries(cash.expected).map(([k, v]) => [k, num(b.count[k]) - v]),
      );
      cash.count = b.count;
      cash.closed = at;
      break;
    case "order": {
      let web = !sell,
        type = web ? b.type : b.table ? "Mesa" : "Balcão",
        delivery = type === "Entrega",
        fee = 0;
      if (web) {
        check(
          (shop.open || (shop.schedule && Date.parse(b.when) > Date.now())) &&
            (delivery ? shop.delivery : type === "Retirada" && shop.pickup),
          "Atendimento indisponível",
        );
        check(
          b.name?.trim() &&
            b.phone?.replace(/\D/g, "").length >= 10 &&
            shop.methods.includes(b.method),
        );
        if (delivery) {
          check(b.address && Object.hasOwn(shop.zones, b.zone));
          fee = num(shop.zones[b.zone]);
        }
      }
      let items = b.items.map((i) => {
        let p = s.products.find((x) => x.id === i.id);
        check(p?.active && p[web ? "web" : "pos"] && num(i.qty) > 0);
        let price = p.price,
          extras = [];
        p.groups.forEach((g, j) => {
          let a = i.options?.[j] || [];
          check(
            Array.isArray(a) &&
              new Set(a).size === a.length &&
              a.length >= g.min &&
              a.length <= g.max,
            "Confira os complementos",
          );
          for (let k of a) {
            let v = g.options[num(k)];
            check(v && v.active !== false);
            price += num(v.price);
            extras.push(v.name);
          }
        });
        check(price === i.price, "Preço mudou. Adicione o produto novamente.");
        stock(p, -i.qty);
        return {
          id: p.id,
          name: p.name,
          price,
          extras,
          qty: i.qty,
          note: String(i.note || ""),
        };
      });
      check(items.length);
      if (type === "Mesa") {
        check(shop.tables.includes(b.table));
        let t = s.orders.find(
          (x) =>
            x.table === b.table &&
            !["Cancelado", "Finalizado", "Transferido"].includes(x.status),
        );
        if (t) {
          t.items.push(...items);
          t.total = total(t);
          t.status = "Novo";
          out.id = t.id;
          break;
        }
      }
      o = {
        id: s.orders.length + 1,
        items,
        at,
        who,
        type,
        table: web ? "" : b.table,
        name: String(b.name || ""),
        phone: String(b.phone || ""),
        address: delivery ? b.address + " " + b.zone : "",
        method: web ? b.method : "",
        when: web ? b.when : "",
        fee,
        extra: 0,
        discount: 0,
        status: "Novo",
        history: [],
      };
      o.total = num(total(o));
      if (web) {
        check(
          b.expected === undefined || b.expected === o.total,
          "Preço ou taxa mudou. Atualize a sacola.",
        );
        if (b.changeFor) {
          check(
            b.method.toLowerCase() === "dinheiro" &&
              num(b.changeFor) >= o.total,
          );
          o.changeFor = b.changeFor;
        }
        if (b.when)
          check(
            shop.schedule && Date.parse(b.when) > Date.now(),
            "Confira o agendamento",
          );
      }
      s.orders.push(o);
      out.id = o.id;
      if (o.phone && !s.clients.some((x) => x.phone === o.phone))
        s.clients.push({ name: o.name, phone: o.phone, address: o.address });
      break;
    }
    case "transfer": {
      check(
        sell &&
          o.table &&
          !o.paid &&
          o.status !== "Cancelado" &&
          shop.tables.includes(b.table) &&
          o.table !== b.table,
      );
      let t = s.orders.find(
        (x) =>
          x.table === b.table &&
          !x.paid &&
          !["Cancelado", "Transferido"].includes(x.status),
      );
      if (!t) {
        t = {
          ...o,
          id: s.orders.length + 1,
          table: b.table,
          items: [],
          history: [],
          at,
        };
        s.orders.push(t);
      }
      let a =
        b.index == null ? o.items.splice(0) : o.items.splice(num(b.index), 1);
      check(a.length);
      t.items.push(...a);
      t.total = total(t);
      o.total = total(o);
      if (!o.items.length) o.status = "Transferido";
      break;
    }
    case "status":
      check(
        cook &&
          o &&
          !o.paid &&
          !["Cancelado", "Transferido"].includes(o.status),
      );
      check(
        [
          "Aceito",
          "Em preparo",
          "Pronto",
          ...(o.type === "Entrega" ? ["Saiu para entrega"] : []),
        ].includes(b.status) ||
          (sell && b.status === "Cancelado" && b.reason),
      );
      o.status = b.status;
      if (o.status === "Cancelado")
        for (let i of o.items)
          stock(
            s.products.find((p) => p.id === i.id),
            i.qty,
          );
      break;
    case "pay":
      check(
        sell &&
          cash &&
          o &&
          !o.paid &&
          !["Cancelado", "Transferido"].includes(o.status),
        "Abra o caixa e confira o pedido",
      );
      o.discount = num(b.discount);
      o.extra = num(b.extra);
      o.total = num(total(o));
      check(
        o.total > 0 && sum(Object.values(b.pay).map(num)) === o.total,
        "Confira a soma dos pagamentos",
      );
      for (let [k, v] of Object.entries(b.pay)) {
        check(shop.methods.includes(k) && !Object.hasOwn(Object.prototype, k));
        cash.expected[k] = (cash.expected[k] || 0) + v;
      }
      o.paid = at;
      o.pay = b.pay;
      o.status = "Finalizado";
      cash.moves.push({ id, at, pay: b.pay });
      break;
    default:
      check(false);
  }
  let event = {
    at,
    who,
    op,
    id: out.id || id,
    reason: b.reason,
    status: b.status,
    table: b.table,
  };
  if (o) o.history.push(event);
  s.log.push({
    ...event,
    beforeRevision: s.rev,
    data: ["product", "stock", "pay", "shop"].includes(op) ? b : undefined,
  });
  s.rev++;
  s.seen[key] = out;
  return out;
}
