import catalog from "./catalog.json" with { type: "json" };
export const initial = () => ({
  products: structuredClone(catalog),
  shop: {
    name: "Doce Lu Bistrô",
    logo: "/doce-lu.webp",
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
  next: 1,
  keys: [],
  clients: [],
  cash: [],
  log: [],
  seen: {},
  rev: 0,
});
// Erro de validação: a mensagem é sempre exibida ao usuário (api/index.js).
export function check(x, m = "Confira os dados") {
  if (!x) throw Object.assign(Error(m), { expose: true });
}
export const closed = ["Cancelado", "Finalizado", "Transferido"],
  KEEP_DAYS = 1,
  spDay = (t) =>
    new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
// Loja aberta agora: manual (open) ou automática pelos horários da semana
// (week[0] = domingo … week[6] = sábado, "08:00-12:00, 14:00-18:00").
export function openNow(shop, now = Date.now()) {
  if (!shop.auto) return !!shop.open;
  let p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(now)
        .map((x) => [x.type, x.value]),
    ),
    d = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
    t = p.hour + ":" + p.minute;
  return String(shop.week?.[d] || "")
    .split(",")
    .some((r) => {
      let [a, z] = r.split("-").map((x) => x?.trim());
      return a && z && t >= a && t < z;
    });
}
// Confere "08:00-12:00, 14:00-18:00": horas até 24:00 e início antes do fim.
export function validWeek(x) {
  return (
    typeof x === "string" &&
    x.length <= 100 &&
    x
      .split(",")
      .filter((r) => r.trim())
      .every((r) => {
        let m = r.trim().match(/^(\d\d):([0-5]\d)\s*-\s*(\d\d):([0-5]\d)$/);
        return (
          m &&
          +m[1] <= 23 &&
          (+m[3] < 24 || (m[3] === "24" && m[4] === "00")) &&
          m[1] + m[2] < m[3] + m[4]
        );
      })
  );
}
// Próximo número de pedido. Independe do tamanho da lista, que diminui
// quando pedidos antigos vão para o histórico.
export function nextId(s) {
  return (s.next ??= Math.max(0, ...s.orders.map((o) => o.id)) + 1);
}
// Período em dias de São Paulo (AAAA-MM-DD), fim inclusivo, até 400 dias.
export function range(from, to) {
  check(
    /^\d{4}-\d\d-\d\d$/.test(from) && /^\d{4}-\d\d-\d\d$/.test(to),
    "Confira o período",
  );
  let a = Date.parse(from + "T00:00:00-03:00"),
    z = Date.parse(to + "T00:00:00-03:00") + 864e5;
  check(a < z && z - a <= 400 * 864e5, "Confira o período: até 400 dias");
  return [new Date(a).toISOString(), new Date(z).toISOString()];
}

// Move para o histórico (tabelas próprias no banco) o que já foi encerrado
// há mais de KEEP_DAYS dias: pedidos finalizados, cancelados ou
// transferidos, caixas fechados e registros de auditoria (mantendo os 200
// mais recentes). O documento de operação fica com pedidos em andamento e
// dos últimos dias, mantendo leitura e gravação rápidas. Retorna null se não
// houver nada a mover.
export function compact(s, now = Date.now()) {
  nextId(s);
  let limit = spDay(now - KEEP_DAYS * 864e5),
    old = (t) => !!t && spDay(t) < limit,
    // Crediário em aberto nunca sai do documento: fica até ser quitado.
    orders = s.orders.filter(
      (o) =>
        closed.includes(o.status) &&
        old(o.paid || o.at) &&
        !(o.credit && !o.paid),
    ),
    ids = new Set(orders.map((o) => o.id)),
    tokens = {};
  for (let k in s.seen)
    if (k.startsWith("Site/") && ids.has(s.seen[k]?.id)) {
      tokens[s.seen[k].id] = k.slice(5);
      delete s.seen[k];
    }
  s.orders = s.orders.filter((o) => !ids.has(o.id));
  let hot = new Set(s.orders.map((o) => o.id));
  // Chaves de repetição antigas: só a do pedido do site ainda em andamento
  // continua necessária (acompanhamento pelo cliente).
  let keys = (s.keys || []).filter(([k, at]) => {
    if (!old(at)) return true;
    if (!(k.startsWith("Site/") && hot.has(s.seen[k]?.id))) delete s.seen[k];
    return false;
  });
  let cut = s.log.length - 200,
    log = s.log.filter((e, i) => i < cut && old(e.at)),
    cash = s.cash.filter((c) => c.closed && old(c.closed));
  s.keys = keys;
  if (!orders.length && !log.length && !cash.length) return null;
  let gone = new Set([...log, ...cash]);
  s.log = s.log.filter((e) => !gone.has(e));
  s.cash = s.cash.filter((c) => !gone.has(c));
  return {
    orders: orders.map((o) => ({
      id: o.id,
      at: o.at,
      paid: o.paid || null,
      status: o.status,
      phone: o.phone || null,
      token: tokens[o.id] || null,
      data: o,
    })),
    log: log.map((e) => ({ at: e.at, data: e })),
    cash: cash.map((c) => ({
      at: c.at,
      closed: c.closed,
      who: c.who,
      data: c,
    })),
  };
}
const num = (x) => {
    check(Number.isSafeInteger(x) && x >= 0 && x < 1e9);
    return x;
  },
  sum = (a) => a.reduce((s, x) => s + x, 0),
  text = (x, max, m) => {
    check(x == null || (typeof x === "string" && x.length <= max), m);
    return String(x ?? "").trim();
  },
  flag = (x) => {
    check(x == null || typeof x === "boolean");
    return !!x;
  },
  names = (a) => {
    check(
      Array.isArray(a) &&
        a.length <= 50 &&
        a.every((x) => typeof x === "string" && x.trim() && x.length <= 40) &&
        new Set(a).size === a.length,
    );
    return a;
  };
// Operações que dependem da tela atual do operador e exigem a revisão vigente.
// As demais validam o próprio estado (pago, cancelado, estoque) e podem ser
// repetidas sobre dados novos sem sobrescrever alterações de outra pessoa.
export const guarded = ["shop", "product"];
// Produto e configurações podem enviar "before" (como estavam na tela). Aí a
// conferência é só daquele registro: pedidos chegando não invalidam a edição,
// mas a alteração de outra pessoa no mesmo produto ou na loja, sim.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b),
  bare = (p) => p && { ...p, stock: undefined };
export function run(s, b, user) {
  let { op, id } = b,
    role = user?.role,
    who = user?.name || "Site",
    manager = ["admin", "gerente"].includes(role),
    // Caixa e gerência cancelam pedidos e cuidam de clientes; o garçom
    // atende mesas, recebe no próprio caixa e lança itens.
    cashier = manager || role === "caixa",
    sell = cashier || role === "garcom",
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
  if (op === "rev") return { rev: s.rev };
  if (op === "history") {
    check(sell, "Acesso inválido");
    check(b.phone == null || cashier, "Acesso inválido");
    let phone = b.phone == null ? null : text(b.phone, 25),
      [a, z] = phone ? ["", "~"] : range(b.from, b.to),
      inside = (t) => t && t >= a && t < z;
    return {
      from: a,
      to: z,
      phone,
      orders: s.orders.filter((o) =>
        phone
          ? (o.phone || "").replace(/\D/g, "") === phone.replace(/\D/g, "")
          : inside(o.at) || inside(o.paid),
      ),
      cash: phone
        ? []
        : (manager ? s.cash : s.cash.filter((x) => x.who === who)).filter(
            (c) => inside(c.at) || inside(c.closed),
          ),
      log: manager && !phone ? s.log.filter((e) => inside(e.at)) : [],
    };
  }
  if (op === "read")
    return {
      shop: { ...shop, open: openNow(shop) },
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
            cashier
              ? x
              : sell
                ? { ...x, phone: undefined, address: undefined }
                : (({
                    id,
                    at,
                    name,
                    type,
                    table,
                    when,
                    items,
                    status,
                    paid,
                    note,
                  }) => ({
                    id,
                    at,
                    name,
                    type,
                    table,
                    when,
                    items,
                    status,
                    paid,
                    note,
                  }))(x),
          )
        : [],
      cash: manager ? s.cash : sell ? s.cash.filter((x) => x.who === who) : [],
      clients: cashier ? s.clients : [],
      log: manager ? s.log.slice(-500) : [],
    };
  check(/^[a-f0-9-]{36}$/.test(b.key));
  let key = who + "/" + b.key;
  if (s.seen[key]) return s.seen[key];
  check(
    !guarded.includes(op) ||
      b.rev === s.rev ||
      (op === "shop" &&
        b.before &&
        same(b.before, { ...shop, open: openNow(shop) })) ||
      (op === "product" && b.product && b.product.id == null) ||
      (op === "product" &&
        b.before &&
        same(
          bare(b.before),
          bare(s.products.find((x) => x.id === b.before.id)),
        )),
    "Dados atualizados. Reabra a operação.",
  );
  if (b.reason != null) b.reason = text(b.reason, 200, "Motivo muito longo");
  let stock = (p, q) => {
    if (p.stock != null) {
      p.stock += q;
      check(!p.block || p.stock >= 0, "Estoque insuficiente: " + p.name);
    }
  };
  let total = (x) =>
    sum(x.items.map((i) => i.qty * i.price)) + x.fee + x.extra - x.discount;
  function setChange(order, cashAmount) {
    delete order.changeFor;
    if (!b.changeFor) return;
    check(
      cashAmount > 0 && num(b.changeFor) > cashAmount,
      "Confira o valor para troco.",
    );
    order.changeFor = b.changeFor;
  }
  function pendingPayment(order) {
    if (b.posMethod === undefined) return;
    check(
      typeof b.posMethod === "string" && shop.methods.includes(b.posMethod),
      "Confira a forma de pagamento.",
    );
    order.method = b.posMethod;
    setChange(
      order,
      order.method.trim().toLowerCase() === "dinheiro" ? order.total : 0,
    );
  }
  // Caixa que recebe um lançamento automático: o do próprio operador (abre
  // com troco zero se estiver fechado); para pedidos do site, o caixa aberto
  // mais recente da gerência/caixa, ou abre um para a gerência.
  function targetCash() {
    if (sell) {
      if (!cash) {
        cash = { who, at, expected: { Dinheiro: 0 }, moves: [] };
        s.cash.push(cash);
      }
      return cash;
    }
    const staff = (s.staff || []).filter((x) => x.enabled !== false);
    const desk = (n) =>
      staff.some(
        (x) => x.name === n && ["admin", "gerente", "caixa"].includes(x.role),
      );
    const open = s.cash.filter((x) => !x.closed);
    let c = open.findLast((x) => desk(x.who)) || open.at(-1);
    if (!c) {
      const owner =
        staff.find((x) => x.role === "admin") ||
        staff.find((x) => ["gerente", "caixa"].includes(x.role));
      c = {
        who: owner?.name || "Loja",
        at,
        expected: { Dinheiro: 0 },
        moves: [],
      };
      s.cash.push(c);
    }
    return c;
  }
  // Pedido com forma de pagamento definida conta como recebido ao ser
  // lançado. Mesa continua aberta até fechar a conta.
  function autoPay(order) {
    if (
      order.paid ||
      order.type === "Mesa" ||
      !shop.methods.includes(order.method) ||
      Object.hasOwn(Object.prototype, order.method)
    )
      return;
    const c = targetCash();
    order.paid = at;
    order.pay = { [order.method]: order.total };
    c.expected[order.method] = (c.expected[order.method] || 0) + order.total;
    c.moves.push({ id: order.id, at, pay: order.pay });
    order.history.push({ op: "pay", who, at, id: order.id, auto: true });
  }
  // Estorna do caixa parte ou todo o valor recebido (cancelamento de pedido
  // ou de item). Se o caixa do recebimento já foi fechado, o estorno entra
  // no caixa de quem cancela.
  function refund(order, amount) {
    if (!order.paid || amount <= 0) return;
    let c = s.cash.find(
      (x) => !x.closed && x.moves.some((m) => m.pay && m.id === order.id),
    );
    if (!c) {
      if (!cash) {
        cash = { who, at, expected: { Dinheiro: 0 }, moves: [] };
        s.cash.push(cash);
      }
      c = cash;
    }
    const back = {};
    for (const [k, v] of Object.entries(order.pay).reverse()) {
      const x = Math.min(v, amount);
      if (!x) continue;
      back[k] = -x;
      order.pay[k] = v - x;
      c.expected[k] = (c.expected[k] || 0) - x;
      amount -= x;
      if (!amount) break;
    }
    c.moves.push({ id: order.id, at, pay: back, refund: true });
  }
  function receive(payment) {
    o.discount = num(b.discount);
    o.extra = num(b.extra);
    o.total = total(o);
    check(o.total >= 0, "Confira o desconto: maior que o total");
    num(o.total);
    check(
      payment &&
        typeof payment === "object" &&
        !Array.isArray(payment) &&
        // Conta zerada por desconto pode ser recebida sem forma de pagamento.
        (Object.keys(payment).length || o.total === 0) &&
        sum(Object.values(payment).map(num)) === o.total,
      "Confira a soma dos pagamentos",
    );
    for (let [k, v] of Object.entries(payment)) {
      check(shop.methods.includes(k) && !Object.hasOwn(Object.prototype, k));
      cash.expected[k] = (cash.expected[k] || 0) + v;
    }
    const actual = Object.keys(payment).filter((k) => payment[k]);
    o.method = actual.join(", ");
    setChange(
      o,
      sum(
        actual
          .filter((k) => k.trim().toLowerCase() === "dinheiro")
          .map((k) => payment[k]),
      ),
    );
    o.paid = at;
    o.pay = payment;
    cash.moves.push({ id: o.id, at, pay: o.pay });
  }
  switch (op) {
    case "shop":
      check(manager);
      let n = b.shop;
      check(n && typeof n === "object" && !Array.isArray(n));
      for (let k of ["open", "schedule", "pickup", "delivery"])
        check(
          typeof n[k] === "boolean",
          "Confira " + k + ": use true ou false",
        );
      for (let k of ["auto", "autoAccept"])
        check(
          n[k] == null || typeof n[k] === "boolean",
          "Confira " + k + ": use true ou false",
        );
      check(
        n.week == null ||
          (Array.isArray(n.week) &&
            n.week.length === 7 &&
            n.week.every(validWeek)),
        "Confira os horários: use 08:00-18:00, início antes do fim (até 24:00)",
      );
      check(
        !n.auto || n.week?.some((x) => x.trim()),
        "Informe ao menos um horário para abrir automaticamente",
      );
      for (let k of [
        "name",
        "logo",
        "address",
        "phone",
        "hours",
        "message",
        "estimate",
        "whatsapp",
        "pixInstructions",
      ])
        text(n[k], 500, "Confira " + k);
      check(n.name?.trim(), "Confira name");
      names(n.methods);
      names(n.tables);
      check(n.sections == null || names(n.sections), "Confira sections");
      check(
        n.zones &&
          typeof n.zones === "object" &&
          !Array.isArray(n.zones) &&
          Object.keys(n.zones).length <= 100 &&
          Object.keys(n.zones).every((k) => k.trim() && k.length <= 60),
        "Confira zones",
      );
      Object.values(n.zones).forEach(num);
      check(
        s.orders.every(
          (x) =>
            !x.table ||
            ["Cancelado", "Finalizado", "Transferido"].includes(x.status) ||
            b.shop.tables.includes(x.table),
        ),
      );
      if (b.company) {
        check(
          role === "admin" && same(s.company, b.previousCompany),
          "Confira o cadastro da empresa antes de salvar",
        );
        const company = {};
        for (const k of ["legalName", "tradeName", "contact", "cnpj", "cep"])
          company[k] = text(b.company[k], 120);
        s.company = company;
      }
      s.shop = b.shop;
      break;
    case "product": {
      check(manager);
      let p = b.product;
      check(p && typeof p === "object");
      check(
        Number.isSafeInteger(p.price) && p.price >= 0 && p.price < 1e9,
        "Confira o preço",
      );
      check(text(p.name, 120) && text(p.cat, 60), "Confira nome e categoria");
      text(p.desc, 1000, "Descrição muito longa");
      text(p.photo, 300, "Confira a foto");
      check(
        Number.isSafeInteger(p.rank) && Number.isSafeInteger(p.low),
        "Confira ordem e alerta de estoque: use números inteiros",
      );
      check(p.low >= 0, "Confira o alerta de estoque");
      for (let k of ["featured", "active", "web", "pos", "block"])
        p[k] = flag(p[k]);
      check(Array.isArray(p.groups) && p.groups.length <= 20);
      for (let g of p.groups) {
        check(
          text(g.name, 80) &&
            Array.isArray(g.options) &&
            g.options.length <= 50 &&
            num(g.min) <= num(g.max) &&
            g.min <= g.options.filter((v) => v.active !== false).length,
          "Confira os complementos",
        );
        g.options.forEach((v) => {
          num(v.price);
          check(text(v.name, 80), "Confira os complementos");
        });
      }
      let old = s.products.find((x) => x.id === p.id);
      let balance = old?.stock ?? null;
      if (Object.hasOwn(b, "balance")) {
        check(
          !old || (old.stock ?? null) === (b.before?.stock ?? null),
          "Saldo mudou. Reabra o produto para conferir.",
        );
        balance = b.balance === null ? null : num(b.balance);
        check(
          !old || balance === old.stock || b.reason,
          "Informe o motivo do ajuste de estoque",
        );
      }
      if (p.archived || old?.archived)
        check(
          role === "admin",
          "Somente o administrador pode arquivar ou restaurar.",
        );
      if (p.archived) {
        p.active = false;
        p.web = false;
        p.pos = false;
      }
      if (old) Object.assign(old, { ...p, stock: balance });
      else
        s.products.push({
          ...p,
          id: Math.max(0, ...s.products.map((x) => x.id)) + 1,
          stock: balance,
        });
      break;
    }
    case "stock": {
      check(manager && b.reason, "Informe o motivo do ajuste");
      let p = s.products.find((x) => x.id === id);
      check(p);
      p.stock = b.value === null ? null : num(b.value);
      break;
    }
    case "client": {
      check(cashier && b.client && typeof b.client === "object");
      let c = {
        name: text(b.client.name, 80, "Confira o nome"),
        phone: text(b.client.phone, 25, "Confira o telefone"),
        address: text(b.client.address, 300, "Confira o endereço"),
        note: text(b.client.note, 500, "Notas muito longas"),
      };
      check(c.name, "Informe o nome");
      check(
        !c.phone || c.phone.replace(/\D/g, "").length >= 10,
        "Confira o telefone com DDD",
      );
      let old = text(b.old, 25);
      // Edição: substitui somente o registro original (pelo telefone anterior
      // ou, sem telefone, pelo nome). Telefone já usado por outro cliente é recusado.
      let same = (x) =>
        old ? x.phone === old : b.edit ? !x.phone && x.name === b.edit : false;
      check(
        !c.phone || !s.clients.some((x) => x.phone === c.phone && !same(x)),
        "Telefone já cadastrado para outro cliente",
      );
      s.clients = s.clients.filter((x) => !same(x));
      s.clients.push(c);
      break;
    }
    case "open":
      check(sell && !cash);
      s.cash.push({ who, at, expected: { Dinheiro: num(b.value) }, moves: [] });
      break;
    case "move":
      check(sell && cash && b.reason, "Abra o caixa e informe o motivo");
      cash.expected.Dinheiro += (b.withdraw ? -1 : 1) * num(b.value);
      check(cash.expected.Dinheiro >= 0);
      cash.moves.push({
        withdraw: !!b.withdraw,
        value: b.value,
        reason: b.reason,
        at,
      });
      break;
    case "close":
      check(sell && cash, "Abra o caixa");
      check(b.count && typeof b.count === "object", "Confira a contagem");
      cash.diff = Object.fromEntries(
        Object.entries(cash.expected).map(([k, v]) => [k, num(b.count[k]) - v]),
      );
      cash.count = b.count;
      cash.closed = at;
      break;
    case "order": {
      let web = !sell,
        type = web
          ? b.type
          : b.table
            ? "Mesa"
            : b.type === "Entrega" && cashier
              ? "Entrega"
              : "Balcão",
        delivery = type === "Entrega",
        fee = 0;
      if (web) {
        check(
          (openNow(shop) ||
            (shop.schedule && Date.parse(b.when) > Date.now())) &&
            (delivery ? shop.delivery : type === "Retirada" && shop.pickup),
          "Atendimento indisponível",
        );
        check(
          text(b.name, 80, "Confira o nome") &&
            text(b.phone, 25, "Confira o telefone").replace(/\D/g, "").length >=
              10 &&
            shop.methods.includes(b.method),
          "Confira nome, WhatsApp e pagamento",
        );
      }
      if (delivery) {
        check(
          shop.delivery &&
            text(b.name, 80) &&
            text(b.phone, 25).replace(/\D/g, "").length >= 10,
          "Confira nome e telefone da entrega",
        );
        check(
          text(b.address, 200, "Endereço muito longo") &&
            Object.hasOwn(shop.zones, b.zone),
          "Confira o endereço e o bairro",
        );
        fee = num(shop.zones[b.zone]);
        check(
          web || b.fee === fee,
          "Taxa alterada. Confira o bairro novamente.",
        );
      }
      text(b.name, 80, "Confira o nome");
      text(b.phone, 25, "Confira o telefone");
      text(b.when, 40, "Confira o agendamento");
      check(
        Array.isArray(b.items) && b.items.length <= 60,
        "Confira os itens da sacola",
      );
      let items = b.items.map((i) => {
        let p = s.products.find((x) => x.id === i?.id);
        check(
          p?.active && p[web ? "web" : "pos"] && num(i.qty) > 0 && i.qty <= 999,
          "Produto indisponível ou quantidade inválida. Atualize a sacola.",
        );
        text(i.note, 200, "Observação muito longa");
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
      if (b.posPay != null)
        check(
          cashier && cash && type !== "Mesa" && b.counterPayment == null,
          "Confira o caixa e o atendimento.",
        );
      if (type === "Mesa") {
        check(shop.tables.includes(b.table));
        // Cada lançamento na mesa é uma rodada: a cozinha vê só o que é novo
        // e o garçom vê o que está pronto para servir.
        for (let i of items) Object.assign(i, { st: "Novo", round: 1 });
        let t = s.orders.find(
          (x) =>
            x.table === b.table &&
            !["Cancelado", "Finalizado", "Transferido"].includes(x.status),
        );
        if (t) {
          let r = Math.max(0, ...t.items.map((i) => i.round || 1)) + 1;
          for (let i of items) i.round = r;
          delete t.bill;
          t.items.push(...items);
          t.total = total(t);
          pendingPayment(t);
          t.status = shop.autoAccept !== false ? "Aceito" : "Novo";
          out.id = t.id;
          o = t;
          break;
        }
      }
      o = {
        id: (nextId(s), s.next++),
        items,
        at,
        who,
        type,
        table: web ? "" : b.table,
        name: String(b.name || ""),
        phone: String(b.phone || ""),
        address: delivery ? b.address + " " + b.zone : "",
        method: web ? b.method : "",
        note: text(b.note, 200, "Observação muito longa"),
        when: web ? b.when : "",
        fee,
        extra: 0,
        discount: 0,
        // Aceite automático (site, PDV e mesa) vale por padrão; a loja pode desligar.
        status: shop.autoAccept !== false ? "Aceito" : "Novo",
        history: [],
      };
      o.total = num(total(o));
      if (!web && b.posPay == null && b.counterPayment == null)
        pendingPayment(o);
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
        if (b.when) {
          let t = Date.parse(b.when);
          check(
            shop.schedule && t > Date.now() && t < Date.now() + 30 * 864e5,
            "Confira o agendamento: escolha um horário futuro, até 30 dias",
          );
          check(
            !shop.auto || openNow(shop, t),
            "Confira o agendamento: a loja está fechada nesse horário",
          );
        }
      }
      if (b.posPay != null) {
        check(
          total(o) + num(b.extra) - num(b.discount) === b.expected,
          "Total alterado. Confira o pedido.",
        );
        receive(b.posPay);
        if (!delivery) o.status = "Finalizado";
        o.history.push({ op: "pay", who, at, id: o.id });
      }
      if (b.counterPayment != null) {
        check(
          !web &&
            cashier &&
            type === "Balcão" &&
            cash &&
            shop.methods.includes(b.counterPayment) &&
            !Object.hasOwn(Object.prototype, b.counterPayment),
          "Confira o caixa e a forma de pagamento",
        );
        check(o.total === b.expected, "Total alterado. Confira o pedido.");
        const method = b.counterPayment;
        o.paid = at;
        o.pay = { [method]: o.total };
        o.method = method;
        o.status = "Finalizado";
        cash.expected[method] = (cash.expected[method] || 0) + o.total;
        cash.moves.push({ id: o.id, at, pay: o.pay });
        o.history.push({ op: "pay", who, at, id: o.id });
      }
      if (b.credit != null) {
        // Crediário (fiado): só no PDV, com cliente identificado. Fica a
        // receber até ser quitado na aba Crediário.
        check(
          b.credit === true &&
            cashier &&
            !web &&
            type !== "Mesa" &&
            b.posPay == null &&
            b.counterPayment == null &&
            b.posMethod == null,
          "Confira o crediário",
        );
        check(
          o.name.trim() && o.phone.replace(/\D/g, "").length >= 10,
          "Crediário exige nome e telefone do cliente",
        );
        o.method = "Crediário";
        o.credit = at;
        if (b.done === true && !delivery) o.status = "Finalizado";
      }
      autoPay(o);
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
          bill: undefined,
          discount: 0,
          extra: 0,
          id: (nextId(s), s.next++),
          table: b.table,
          items: [],
          history: [],
          at,
        };
        s.orders.push(t);
      }
      check(
        b.index == null || o.items[num(b.index)]?.name === b.name,
        "Dados atualizados. Reabra a operação.",
      );
      let a =
        b.index == null ? o.items.splice(0) : o.items.splice(num(b.index), 1);
      check(a.length, "Nada para transferir");
      delete t.bill;
      t.items.push(...a);
      t.total = total(t);
      o.total = total(o);
      if (!o.items.length) o.status = "Transferido";
      break;
    }
    case "status":
      check(cook, "Acesso inválido");
      check(b.status !== "Cancelado" || b.reason, "Informe o motivo");
      check(
        o && !["Cancelado", "Transferido", "Finalizado"].includes(o.status),
        "Pedido não encontrado ou já encerrado",
      );
      check(
        [
          "Aceito",
          "Em preparo",
          "Pronto",
          ...(o.type === "Entrega" ? ["Saiu para entrega"] : []),
        ].includes(b.status) ||
          ((o.paid || o.credit) && b.status === "Finalizado") ||
          (cashier && b.status === "Cancelado" && b.reason),
        "Confira a situação do pedido.",
      );
      if (b.status === "Cancelado" && o.paid) {
        refund(o, o.total);
        delete o.paid;
        delete o.pay;
        delete o.changeFor;
      }
      o.status = b.status;
      if (o.status === "Pronto")
        for (let i of o.items) if (i.st === "Novo") i.st = "Pronto";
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
      receive(b.pay);
      // Mesa fecha no recebimento. Balcão, retirada e entrega pagos antes do
      // preparo continuam na fila até ficarem prontos e serem finalizados.
      if (
        o.type === "Mesa" ||
        ["Pronto", "Saiu para entrega"].includes(o.status)
      )
        o.status = "Finalizado";

      break;
    case "served": {
      // Garçom confirma que levou à mesa o que a cozinha deixou pronto.
      check(
        cook && o?.table && !closed.includes(o.status),
        "Mesa não encontrada ou já fechada",
      );
      let n = 0;
      o.items.forEach((i, k) => {
        if (i.st === "Pronto" && (b.index == null || num(b.index) === k)) {
          i.st = "Entregue";
          n++;
        }
      });
      check(n, "Nada pronto para servir");
      break;
    }
    case "bill":
      // Conta pedida: aparece destacada para o caixa e para os garçons.
      check(
        sell && o?.table && !o.paid && !closed.includes(o.status),
        "Mesa não encontrada ou já fechada",
      );
      if (b.on === false) delete o.bill;
      else o.bill = at;
      break;
    case "void": {
      // Cancela um item da conta, com motivo. O garçom só cancela o que a
      // cozinha ainda não aceitou; caixa e gerência, qualquer item não pago.
      check(
        sell && o && (!o.paid || cashier) && !closed.includes(o.status),
        "Pedido não encontrado ou já encerrado",
      );
      let k = num(b.index),
        i = o.items[k];
      check(i && i.name === b.name, "Dados atualizados. Reabra a operação.");
      check(b.reason, "Informe o motivo");
      check(
        // Com aceite automático o pedido já nasce "Aceito": o garçom ainda
        // cancela enquanto a cozinha não começou o preparo.
        cashier || (i.st === "Novo" && ["Novo", "Aceito"].includes(o.status)),
        "Item já está na cozinha. Peça ao caixa ou à gerência.",
      );
      o.items.splice(k, 1);
      let p = s.products.find((x) => x.id === i.id);
      if (p) stock(p, i.qty);
      b.reason = b.reason + " · " + i.qty + " × " + i.name;
      const before = o.total;
      o.total = total(o);
      if (o.paid) refund(o, before - Math.max(0, o.total));
      if (!o.items.length) {
        o.status = "Cancelado";
        delete o.paid;
        delete o.pay;
      }
      break;
    }
    case "avail": {
      // Pausar/reativar produto com um toque (não altera outros campos).
      check(manager);
      let p = s.products.find((x) => x.id === id);
      check(p && !p.archived && typeof b.active === "boolean");
      p.active = b.active;
      break;
    }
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
  // Dados anteriores ao controle de idade das chaves recebem a data atual.
  s.keys ??= Object.keys(s.seen).map((k) => [k, at]);
  s.seen[key] = out;
  s.keys.push([key, at]);
  return out;
}
