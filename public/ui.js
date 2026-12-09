const $ = (x) => document.querySelector(x),
  main = $("main"),
  d = $("dialog"),
  admin = location.pathname === "/painel",
  esc = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  money = (x) =>
    (x / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
  btn = (t, f, c = "", off = false) =>
    '<button class="' +
    c +
    '" onclick="' +
    esc(f) +
    '" ' +
    (off ? "disabled" : "") +
    ">" +
    esc(t) +
    "</button>",
  field = (k, t, v = "", type = "text") =>
    "<label>" +
    esc(t) +
    '<input id="' +
    k +
    '" type="' +
    type +
    '" value="' +
    esc(v) +
    '"></label>',
  v = (k) => $("#" + k).value.trim(),
  n = (k) => Math.round(Number(v(k).replace(",", ".")) * 100),
  sel = (k, a) =>
    '<select id="' +
    k +
    '">' +
    a.map((x) => "<option>" + esc(x) + "</option>").join("") +
    "</select>",
  pic = (p) =>
    p.photo ? '<img loading="lazy" alt="" src="' + esc(p.photo) + '">' : "",
  json = (x) => JSON.stringify(x, null, 2),
  show = (h) => {
    d.innerHTML = btn("× Fechar", "d.close()") + h;
    d.showModal();
    d.scrollTop = 0;
  },
  key = () => crypto.randomUUID();
let s,
  h,
  // Histórico consultado no servidor (períodos, auditoria, cliente).
  hist = null,
  histKey = "",
  extra = [],
  page = admin ? "Pedidos" : "Loja",
  cat = "",
  q = "",
  cart = JSON.parse(
    (admin ? sessionStorage : localStorage).getItem("bag" + admin) || "[]",
  ),
  token =
    (admin ? sessionStorage : localStorage).getItem("token" + admin) || key(),
  busy = false,
  audio,
  last,
  filter = "",
  date = "",
  channel = "",
  end = "",
  fav = JSON.parse(localStorage.fav || "[]"),
  loginError = "",
  revCheck = true,
  // Mesa escolhida no mapa de mesas para o próximo lançamento no PDV.
  tableSel = "",
  lastNew,
  lastReady;
function save() {
  (admin ? sessionStorage : localStorage).setItem(
    "bag" + admin,
    JSON.stringify(cart),
  );
  (admin ? sessionStorage : localStorage).setItem("token" + admin, token);
}
async function api(op, data = {}) {
  let r = await fetch("/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Painel usa a sessão (cookie HttpOnly); a vitrine nunca usa.
      "X-Doce": admin ? "1" : "site",
    },
    body: JSON.stringify({ op, rev: s?.rev, key: key(), ...data }),
  }).catch(() => {
    throw Error("Sem conexão. Confira a internet e tente novamente.");
  });
  let x = await r.json().catch(() => ({
    error: "Sem resposta do servidor. Confira a conexão e tente novamente.",
  }));
  if (x.error) throw Error(x.error);
  return x;
}
async function refresh(force = false) {
  try {
    // Sem mudanças no servidor, evita reler o documento completo.
    if (!force && s && revCheck && admin) {
      let r = await api("rev").catch(() => (revCheck = false));
      if (r?.rev === s.rev) return;
    }
    let a = await api("read");
    // Sessão vencida, desativada ou com senha trocada: volta à entrada.
    if (admin && a.expired && !a.role) {
      loginError = "Sessão encerrada. Entre novamente.";
      force = true;
    }
    // Alerta de pedido novo antes de qualquer espera: toca mesmo com
    // formulário aberto ou campo em digitação (a tela atualiza depois).
    let top = a.orders.at(-1)?.id || 0,
      count = (st) =>
        a.orders.reduce(
          (n, o) =>
            n + (live(o) ? o.items.filter((i) => i.st === st).length : 0),
          0,
        ),
      fresh = count("Novo"),
      ready = a.role === "cozinha" ? 0 : count("Pronto"),
      beep = (title) => {
        if (audio) {
          let o = audio.createOscillator();
          o.connect(audio.destination);
          o.start();
          o.stop(audio.currentTime + 0.38);
        }
        document.title = title;
      };
    if (admin && last != null) {
      if (top > last || fresh > lastNew) beep("● Novo pedido · Doce Lu");
      if (ready > lastReady) beep("● Pronto para servir · Doce Lu");
    }
    last = Math.max(last ?? 0, top);
    lastNew = fresh;
    lastReady = ready;
    if (
      !force &&
      (d.open ||
        document.activeElement.matches("input,textarea,select") ||
        a.rev === s?.rev)
    )
      return;
    document.title = "Doce Lu Bistrô";
    s = a;
    h = s.shop;
    if (s.role === "garcom" && !["Mesas", "PDV", "Caixa"].includes(page))
      page = "Mesas";
    histKey = "";
    if (!admin) reconcile();
    if (admin || force) draw();
    else redraw();
  } catch (e) {
    if (force)
      main.innerHTML =
        esc(e.message) + btn("Tentar novamente", "refresh(true)");
  }
}
async function act(op, data) {
  if (busy) return;
  busy = true;
  try {
    let r = await api(op, data);
    d.close();
    if (op === "order") {
      if (!admin) rememberOrder(r.id);
      cart = [];
      token = key();
      save();
      page = admin ? (data.table ? "Mesas" : "Pedidos") : "Loja";
      if (!admin) success(r.id, data);
      else if (data.table) {
        tableSel = "";
        notice(data.table + ": enviado para a cozinha");
      } else alert("Pedido nº " + r.id + " registrado. Pagamento pendente.");
    }
    await refresh(true);
  } catch (e) {
    if (admin) alert(e.message);
    else notice(e.message);
    // Dados mudaram no servidor: recarrega para o operador refazer com a
    // situação atual, e para o cliente ver preços, taxas e disponibilidade.
    if (
      /^(Dados|Preço|Produto|Estoque|Atendimento|Acesso expirado)/.test(
        e.message,
      )
    ) {
      if (admin) d.close();
      busy = false;
      await refresh(true);
      if (!admin && d.open && cart.length) basket();
    }
  } finally {
    busy = false;
  }
}
function go(p) {
  page = p;
  q = cat = "";
  draw();
  scrollTo(0, 0);
}
function draw() {
  if (!admin) return storefront();
  if (admin && !s.role) {
    main.innerHTML =
      "<h1>Equipe Doce Lu</h1>" +
      (loginError ? '<p role="alert">' + esc(loginError) + "</p>" : "") +
      btn("Primeiro acesso", "setupForm()") +
      field("user", "Usuário") +
      field("pass", "Senha", "", "password") +
      btn("Entrar", "signIn()", "gold");
    return;
  }
  let mgr = ["admin", "gerente"].includes(s.role),
    tabs =
      s.role === "cozinha"
        ? ["Pedidos"]
        : s.role === "garcom"
          ? ["Mesas", "PDV", "Caixa"]
          : [
              "Pedidos",
              "PDV",
              "Mesas",
              "Caixa",
              "Clientes",
              ...(mgr
                ? ["Produtos", "Configurações", "Relatórios", "Auditoria"]
                : []),
            ];
  main.innerHTML = admin
    ? "<h2>" +
      esc(h.name) +
      " · " +
      esc(s.who) +
      "</h2>" +
      tabs
        .map((t) => btn(t, "go('" + t + "')", page === t ? "on" : ""))
        .join("") +
      btn("Sair", "api('logout').finally(()=>location.reload())")
    : "<header>" +
      btn("☰", "info()") +
      '<img src="' +
      esc(h.logo) +
      '">' +
      btn("⌕", "$('#search').focus()") +
      "</header><section><div>" +
      (h.open ? "Aberto" : "Fechado · consulte o cardápio") +
      "</div><h1>Confeitaria<br>artesanal<br>com muito<br><em>sabor!</em></h1>" +
      btn(
        "Ver cardápio →",
        "$('#search').scrollIntoView({behavior:'smooth'})",
        "gold",
      ) +
      "</section><p>" +
      esc(h.message) +
      "</p>";
  if (["Loja", "Favoritos", "PDV", "Produtos"].includes(page)) {
    let cats = [...new Set(s.products.map((p) => p.cat))];
    main.innerHTML +=
      "<aside>" +
      ["Tudo", ...cats]
        .map(
          (t, i) =>
            '<button onclick="category(' +
            i +
            ')" class="' +
            ((cat || "Tudo") === t ? "on" : "") +
            '">' +
            pic(s.products.find((p) => (!i || p.cat === t) && p.photo) || {}) +
            esc(t) +
            "</button>",
        )
        .join("") +
      "</aside><h2>" +
      (page === "Loja" ? "Nossas Delícias" : page) +
      "</h2>" +
      (page === "PDV" && tableSel
        ? '<p class="tablebar">Lançando para <b>' +
          esc(tableSel) +
          "</b>" +
          btn("Trocar", "tableSel='';draw()") +
          "</p>"
        : "") +
      field("search", "Buscar produto", q, "search") +
      (page === "Produtos"
        ? btn("Novo produto", "editProduct(0)") +
          '<label>Conferir CSV original<input type=file accept=".csv" onchange="preview(this)"></label>'
        : "") +
      '<div class="grid" id="list"></div><nav>' +
      (admin
        ? ""
        : btn("Início", "go('Loja')") +
          btn("♡ Favoritos", "go('Favoritos')") +
          btn("Loja", "info()")) +
      btn(
        (page === "PDV" && tableSel ? tableSel : "Sacola") +
          " · " +
          money(sub()) +
          (cart.length
            ? " · " + cart.reduce((a, i) => a + i.qty, 0) + " item(ns)"
            : ""),
        "bag()",
        "gold",
      ) +
      "</nav>";
    $("#search").oninput = () => {
      q = v("search");
      list();
    };
    list();
  } else panel();
}
function category(i) {
  cat = [...new Set(s.products.map((p) => p.cat))][i - 1] || "";
  list();
  document
    .querySelectorAll("aside button")
    .forEach((b, j) => b.classList.toggle("on", i === j));
}
function info() {
  show(
    "<h2>" +
      esc(h.name) +
      "</h2>" +
      [
        h.address,
        h.phone || "Telefone pendente",
        h.hours || "Horários pendentes",
        h.methods.join(", ") || "Pagamentos pendentes",
      ]
        .map(esc)
        .join("<p>"),
  );
}
const norm = (x) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
function list() {
  $("#list").innerHTML =
    s.products
      .filter(
        (p) =>
          (!cat || p.cat === cat) &&
          norm(p.name).includes(norm(q)) &&
          (page !== "Favoritos" || fav.includes(p.id)) &&
          (page !== "PDV" || p.pos),
      )
      .sort((a, b) => a.rank - b.rank)
      .map(
        (p) =>
          (page === "Produtos" ? '<div class="pitem">' : "") +
          '<button class="item" onclick="' +
          (page === "Produtos" ? "editProduct" : "detail") +
          "(" +
          p.id +
          ')">' +
          pic(p) +
          "<span>" +
          esc(p.name) +
          "<small>" +
          esc(admin ? p.desc : sentence(p.desc)) +
          "</small><b>" +
          money(p.price) +
          (p.active ? "" : " · Indisponível") +
          "</b>" +
          (page === "Produtos"
            ? "Estoque " +
              (p.stock ?? "livre") +
              (p.stock != null && p.stock <= p.low ? " · BAIXO" : "")
            : "") +
          '</span><strong class="gold">+</strong></button>' +
          (page === "Produtos"
            ? btn(
                p.active ? "Pausar" : "Reativar",
                "toggleProduct(" + p.id + ")",
                p.active ? "" : "gold",
              ) + "</div>"
            : ""),
      )
      .join("") || "Nenhum produto encontrado.";
}
const prod = (id) => s.products.find((p) => p.id === id),
  sub = () => cart.reduce((a, i) => a + i.price * i.qty, 0);
function detail(id, k = -1) {
  let p = prod(id),
    i = cart[k];
  show(
    pic(p) +
      "<h2>" +
      esc(admin ? p.name : tidy(p.name)) +
      "</h2>" +
      esc(admin ? p.desc : sentence(p.desc)) +
      "<b>" +
      money(p.price) +
      "</b>" +
      btn(
        fav.includes(id) ? "♥ Remover favorito" : "♡ Favoritar",
        "favorite(" + id + "," + k + ")",
      ) +
      p.groups
        .map(
          (g, j) =>
            "<h3>" +
            esc(g.name) +
            " (" +
            g.min +
            " a " +
            g.max +
            ")</h3>" +
            g.options
              .map(
                (o, l) =>
                  '<label><input type=checkbox class="g' +
                  j +
                  '" value="' +
                  l +
                  '" ' +
                  (o.active === false
                    ? "disabled"
                    : i?.options[j]?.includes(l)
                      ? "checked"
                      : "") +
                  ">" +
                  esc(o.name) +
                  " " +
                  money(o.price) +
                  "</label>",
              )
              .join(""),
        )
        .join("") +
      field("qty", "Quantidade", i?.qty || 1, "number") +
      field("note", "Observações", i?.note) +
      btn("Salvar na sacola", "add(" + id + "," + k + ")", "gold", !p.active),
  );
  if (!admin) productSheet(p, k);
}
function favorite(id, k) {
  if (!admin) {
    fav = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id];
    localStorage.fav = json(fav);
    document.querySelector(".heartBtn").textContent = fav.includes(id)
      ? "♥ Favorito"
      : "♡ Favoritar";
    storefront();
    return;
  }
  fav = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id];
  localStorage.fav = json(fav);
  detail(id, k);
  if (admin) list();
  else storefront();
}
function add(id, k) {
  let p = prod(id),
    price = p.price,
    options = p.groups.map((g, j) =>
      Array.from(document.querySelectorAll(".g" + j + ":checked"), (x) => {
        price += g.options[x.value].price;
        return +x.value;
      }),
    ),
    qty = +v("qty");
  if (
    !Number.isInteger(qty) ||
    qty < 1 ||
    options.some(
      (a, j) => a.length < p.groups[j].min || a.length > p.groups[j].max,
    )
  )
    return admin
      ? alert("Confira quantidade e complementos")
      : invalidGroups(p);
  cart[k < 0 ? cart.length : k] = {
    id,
    name: p.name,
    price,
    qty,
    options,
    extras: options.flatMap((a, j) =>
      a.map((l) => p.groups[j].options[l].name),
    ),
    note: v("note"),
  };
  changed();
  d.close();
  if (!admin) {
    notifyBag();
    if (k >= 0) basket();
  }
}
function changed() {
  token = key();
  save();
  if (admin) draw();
  else redraw();
}
const line = (i) =>
  "<p>" +
  i.qty +
  " × " +
  esc(admin ? i.name : tidy(i.name)) +
  " · " +
  money(i.qty * i.price) +
  "<br>" +
  esc(i.extras.join(", ")) +
  " " +
  esc(i.note) +
  "</p>";
function bag() {
  if (!admin) return basket();
  show(
    "<h2>Sacola</h2>" +
      cart
        .map(
          (i, k) =>
            line(i) +
            btn("Editar", "detail(" + i.id + "," + k + ")") +
            btn("Remover", "cart.splice(" + k + ",1);changed();bag()"),
        )
        .join("") +
      "<b>Subtotal " +
      money(sub()) +
      "</b>" +
      (cart.length
        ? field("customer", "Nome") +
          field("phone", "Telefone") +
          (admin
            ? btn("Selecionar cliente", "choose()") +
              "<p>Atendimento</p>" +
              sel("table", ["Balcão", ...h.tables])
            : sel("type", [
                ...(h.pickup ? ["Retirada"] : []),
                ...(h.delivery ? ["Entrega"] : []),
              ]) +
              '<div id="delivery">' +
              sel("zone", Object.keys(h.zones)) +
              field("address", "Endereço e número") +
              "</div>" +
              sel("method", h.methods) +
              (h.schedule
                ? field(
                    "when",
                    "Agendar (horário de São Paulo)",
                    "",
                    "datetime-local",
                  )
                : "")) +
          '<b id="total"></b>' +
          btn(
            admin ? "Lançar pedido" : "Confirmar pedido",
            "submitOrder()",
            "gold",
            !admin &&
              ((!h.open && !h.schedule) ||
                !h.methods.length ||
                (!h.delivery && !h.pickup)),
          )
        : "Sua sacola está vazia."),
  );
  if ($("#type")) {
    $("#type").onchange = $("#zone").onchange = fees;
    fees();
  }
  if (admin && tableSel && $("#table")) $("#table").value = tableSel;
}
function fees() {
  let a = v("type") === "Entrega",
    f = a ? h.zones[v("zone")] || 0 : 0;
  $("#delivery").hidden = !a;
  $("#total").textContent =
    "Entrega " + money(f) + " · Total " + money(sub() + f);
}
function choose() {
  let c = s.clients.find((x) => x.phone === prompt("Telefone cadastrado"));
  if (c) {
    $("#customer").value = c.name;
    $("#phone").value = c.phone;
  }
}
function submitOrder() {
  act("order", {
    key: token,
    items: cart,
    name: v("customer"),
    phone: v("phone"),
    ...(admin
      ? { table: $("#table").selectedIndex ? v("table") : "" }
      : {
          type: v("type"),
          zone: v("zone"),
          address: v("address"),
          method: v("method"),
          when: $("#when") && v("when") ? v("when") + ":00-03:00" : "",
        }),
  });
}
const day = (t) =>
    new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }),
  period = (t) => (!date || day(t) >= date) && (!end || day(t) <= end),
  live = (o) => !["Finalizado", "Cancelado", "Transferido"].includes(o.status),
  order = (id) =>
    s.orders.find((o) => o.id === id) || extra.find((o) => o.id === id),
  pretty = (x) => "<pre>" + esc(json(x)) + "</pre>",
  printBtn = btn("Imprimir", "window.print()");
// Painel abre no dia atual (horário de São Paulo). Pedidos em andamento
// aparecem sempre, mesmo de dias anteriores.
if (admin) date = end = day(Date.now());
function panel() {
  let html = "<h2>" + page + "</h2>",
    cash = s.cash.find((x) => x.who === s.who && !x.closed);
  if (["Pedidos", "Relatórios", "Auditoria"].includes(page))
    html +=
      field("start", "De", date, "date") +
      field("end", "Até", end, "date") +
      (page === "Pedidos"
        ? field("filter", "Situação", filter) +
          field("channel", "Atendimento", channel)
        : "") +
      btn(
        "Filtrar",
        "date=v('start');end=v('end');filter=$('#filter')?v('filter'):'';channel=$('#channel')?v('channel'):'';draw()",
      );
  let past = page === "Pedidos" && date && date < day(Date.now()),
    src =
      past || ["Relatórios", "Auditoria"].includes(page) ? loadHistory() : s;
  if (!src) html += "<p>Carregando histórico…</p>";
  else if (src.error) html += '<p role="alert">' + esc(src.error) + "</p>";
  if (page === "Pedidos")
    html +=
      btn("Ativar som", "audio=new AudioContext();audio.resume()") +
      merged(past ? src : s)
        .reverse()
        .filter(
          (o) =>
            (live(o) || period(o.at)) &&
            norm(o.status).includes(norm(filter)) &&
            norm(o.type).includes(norm(channel)),
        )
        .map(card)
        .join("");
  if (page === "Mesas")
    html += h.tables.length
      ? "<p>Toque na mesa para lançar, servir, pedir a conta ou receber.</p>" +
        '<div class="tables">' +
        h.tables.map(tableTile).join("") +
        "</div>" +
        (s.cash.some((x) => x.who === s.who && !x.closed)
          ? ""
          : "<p>Seu caixa está fechado: abra em Caixa para receber nas mesas.</p>")
      : "<p>Nenhuma mesa cadastrada. A gerência cadastra em Configurações.</p>";
  if (page === "Caixa")
    html +=
      (cash
        ? pretty(cash.expected) +
          field("amount", "Valor em reais") +
          field("reason", "Motivo") +
          btn("Suprimento", "move(false)") +
          btn("Sangria", "move(true)") +
          btn("Conferir e fechar", "closeCash()")
        : field("amount", "Fundo em reais") +
          btn("Abrir caixa", "act('open',{value:n('amount')})")) +
      s.cash
        .map(
          (x, j) =>
            "<p>" +
            esc(x.who) +
            " " +
            esc(x.at) +
            " " +
            btn(
              x.closed ? "Fechamento" : "Movimentos",
              "show(pretty(s.cash[" + j + "])+printBtn)",
            ) +
            "</p>",
        )
        .join("");
  if (page === "Clientes")
    html +=
      field("find", "Nome ou telefone", q) +
      btn("Buscar", "q=v('find');draw()") +
      btn("Cadastrar", "client(-1)") +
      s.clients
        .map((c, j) =>
          norm(c.name + " " + c.phone).includes(norm(q))
            ? btn(c.name + " " + c.phone, "client(" + j + ")")
            : "",
        )
        .join("");
  if (page === "Configurações") html += settings();
  if (page === "Configurações" && s.role === "admin")
    html += btn("Equipe", "team()");
  if (page === "Auditoria" && src?.log)
    html += pretty(src.log.slice().reverse());
  if (page === "Relatórios" && src?.orders)
    html +=
      "Vendas pela data do recebimento, líquidas de descontos, incluindo taxas e acréscimos. Cancelamentos pela abertura. Caixa em centavos." +
      pretty(report(src)) +
      btn("Exportar JSON", "download()");
  main.innerHTML += html;
  if ($("#mode")) $("#mode").selectedIndex = h.auto ? 0 : h.open ? 1 : 2;
}
// Pedidos do período: histórico do servidor somado aos do documento atual
// (estes prevalecem por estarem mais novos), sempre com os em andamento.
function merged(src) {
  let m = new Map((src?.orders || []).map((o) => [o.id, o]));
  for (let o of s.orders) m.set(o.id, o);
  return [...m.values()].sort((a, b) => a.id - b.id);
}
function loadHistory() {
  let k = page + "|" + date + "|" + end;
  if (histKey === k) return hist;
  histKey = k;
  hist = null;
  api("history", {
    from: date || day(Date.now() - 30 * 864e5),
    to: end || day(Date.now()),
  })
    .catch((e) => ({ error: e.message }))
    .then((r) => {
      // Descarta respostas de filtros anteriores que chegam fora de ordem.
      if (histKey !== k) return;
      hist = r;
      extra = r.orders || [];
      // Não apaga datas em digitação; o botão Filtrar redesenha depois.
      if (!d.open && !document.activeElement.matches("input,select")) draw();
    });
  return null;
}
function card(o) {
  let id = o.id;
  return (
    "<article><b>#" +
    id +
    " · " +
    esc(o.type) +
    " " +
    esc(o.table) +
    " · " +
    esc(o.status) +
    (o.bill ? " · CONTA PEDIDA" : "") +
    "</b>" +
    esc(new Date(o.at).toLocaleString("pt-BR")) +
    " " +
    esc(o.name) +
    " " +
    esc(o.phone) +
    " " +
    esc(o.address) +
    " " +
    esc(o.when) +
    items(o) +
    (s.role === "cozinha"
      ? ""
      : "<b>" +
        money(o.total) +
        " · " +
        esc(o.method) +
        (o.changeFor ? " · Troco para " + money(o.changeFor) : "") +
        (o.paid ? " · Recebido manualmente" : " · Sem recebimento") +
        "</b>") +
    (s.role === "cozinha" && o.paid && live(o)
      ? "<b>Pago · finalize ao entregar</b>"
      : "") +
    btn("Comanda", "receipt(" + id + ",0)") +
    (s.role === "cozinha"
      ? ""
      : btn("Histórico", "show(pretty(order(" + id + ")))")) +
    (live(o)
      ? [
          "Aceito",
          "Em preparo",
          "Pronto",
          ...(o.type === "Entrega" ? ["Saiu para entrega"] : []),
          ...(o.paid ? ["Finalizado"] : []),
        ]
          .map((t) =>
            btn(t, "act('status',{id:" + id + ",status:'" + t + "'})"),
          )
          .join("") +
        (s.role === "cozinha"
          ? ""
          : o.paid
            ? btn("Comprovante", "receipt(" + id + ",2)")
            : btn(
                "Cancelar",
                "act('status',{id:" +
                  id +
                  ",status:'Cancelado',reason:prompt('Motivo')})",
              ) +
              (o.table
                ? btn("Transferir", "transfer(" + id + ")") +
                  btn("Pré-conta", "receipt(" + id + ",1)")
                : "") +
              btn("Receber e finalizar", "pay(" + id + ")", "gold"))
      : o.paid
        ? btn("Comprovante", "receipt(" + id + ",2)")
        : "") +
    "</article>"
  );
}
function receipt(id, k) {
  let o = order(id);
  show(
    "<h2>" +
      ["Preparo", "Pré-conta · em aberto", "Comprovante não fiscal"][k] +
      " #" +
      id +
      "</h2>" +
      [h.name, o.type, o.table, o.name, o.address, o.when].map(esc).join(" ") +
      (k ? o.items.map(line).join("") : items(o, true)) +
      (k
        ? "Entrega " +
          money(o.fee) +
          " • Desconto " +
          money(o.discount) +
          " • Acréscimo " +
          money(o.extra) +
          "<b>Total " +
          money(o.total) +
          "</b>" +
          Object.entries(o.pay || {})
            .map(([m, x]) => esc(m) + " " + money(x))
            .join("<br>")
        : "") +
      printBtn,
  );
}
function transfer(id) {
  show(
    sel("dest", h.tables) +
      sel("part", ["Conta inteira", ...order(id).items.map((i) => i.name)]) +
      btn(
        "Transferir",
        "act('transfer',{id:" +
          id +
          ",table:v('dest'),index:$('#part').selectedIndex-1<0?null:$('#part').selectedIndex-1})",
      ),
  );
}
function payments(a) {
  return a.map((m, j) => field("p" + j, m, "0")).join("");
}
function values(a) {
  return Object.fromEntries(a.map((m, j) => [m, n("p" + j)]));
}
function pay(id) {
  show(
    "<h2>" +
      money(order(id).total) +
      "</h2>Confirme o recebimento na maquininha ou no banco antes de registrar. Valores em reais." +
      field("discount", "Desconto", 0) +
      field("extra", "Acréscimo", 0) +
      payments(h.methods) +
      btn(
        "Confirmar recebimento manual",
        "act('pay',{id:" +
          id +
          ",discount:n('discount'),extra:n('extra'),pay:values(h.methods)})",
      ),
  );
}
function move(withdraw) {
  act("move", { withdraw, value: n("amount"), reason: v("reason") });
}
let methods;
function closeCash() {
  methods = Object.keys(
    s.cash.find((x) => x.who === s.who && !x.closed).expected,
  );
  show(
    "Informe os valores em reais" +
      payments(methods) +
      btn("Fechar caixa", "act('close',{count:values(methods)})"),
  );
}
function client(j) {
  let c = s.clients[j] || {};
  show(
    field("cn", "Nome", c.name) +
      field("cp", "Telefone", c.phone) +
      field("ca", "Endereços", c.address) +
      field("co", "Notas internas", c.note) +
      btn(
        "Salvar",
        "act('client',{old:" +
          JSON.stringify(c.phone || "") +
          ",edit:" +
          JSON.stringify(c.phone ? "" : c.name || "") +
          ",client:{name:v('cn'),phone:v('cp'),address:v('ca'),note:v('co')}})",
      ) +
      '<div id="corders">' +
      (c.phone ? "Carregando pedidos…" : "") +
      "</div>",
  );
  if (c.phone)
    api("history", { phone: c.phone })
      .then((r) => {
        extra = r.orders;
        if ($("#corders"))
          $("#corders").innerHTML =
            r.orders.slice().reverse().map(card).join("") || "Sem pedidos.";
      })
      .catch((e) => $("#corders") && ($("#corders").textContent = e.message));
}
function editor(op, x) {
  show(
    'Configuração avançada em JSON. Confira antes de salvar.<textarea id="data">' +
      esc(json(x)) +
      "</textarea>" +
      btn("Salvar", 'commitEdit("' + op + '")'),
  );
}
function commitEdit(op) {
  try {
    act(op, {
      [op]: JSON.parse(v("data")),
      before: op === "shop" ? h : undefined,
    });
  } catch {
    alert("JSON inválido");
  }
}
let editing;
function editProduct(id) {
  let p = (editing = prod(id) || {
    active: true,
    web: true,
    pos: true,
    groups: [],
    low: 0,
    block: true,
    rank: 99,
  });
  show(
    field("pn", "Nome", p.name) +
      field("pc", "Categoria", p.cat) +
      field("pd", "Descrição", p.desc) +
      field("pp", "Preço em reais", (p.price || 0) / 100) +
      field("ph", "Foto (URL ou caminho)", p.photo) +
      '<label>Enviar foto<input type=file accept="image/*" onchange="photo(this)"></label>' +
      field("rank", "Ordem", p.rank) +
      field("low", "Alerta de estoque", p.low) +
      Object.entries({
        featured: "Destacar na vitrine",
        active: "Disponível",
        web: "Cardápio",
        pos: "PDV",
        block: "Bloquear estoque negativo",
      })
        .map(
          ([k, t]) =>
            '<label><input type=checkbox id="' +
            k +
            '" ' +
            (p[k] ? "checked" : "") +
            ">" +
            t +
            "</label>",
        )
        .join("") +
      "<p>Complementos: um grupo por linha, no formato <b>Nome (mín-máx): Opção, Opção +3,00</b>. Acrescente (indisponível) para pausar uma opção.</p>" +
      '<textarea id="groups" rows="4" placeholder="Cobertura (1-1): Brigadeiro, Ninho +3,00">' +
      esc(groupsText(p.groups)) +
      "</textarea>" +
      btn("Salvar produto", "saveProduct()", "gold") +
      (id
        ? field("balance", "Saldo (vazio desliga controle)", p.stock ?? "") +
          field("why", "Motivo do ajuste") +
          btn(
            "Atualizar somente estoque",
            "act('stock',{id:" +
              id +
              ",value:v('balance')===''?null:+v('balance'),reason:v('why')})",
          )
        : ""),
  );
}
function saveProduct() {
  try {
    act("product", {
      before: editing.id ? editing : undefined,
      product: {
        ...editing,
        name: v("pn"),
        cat: v("pc"),
        desc: v("pd"),
        price: n("pp"),
        photo: v("ph"),
        rank: +v("rank"),
        low: +v("low"),
        groups: parseGroups(v("groups")),
        ...Object.fromEntries(
          ["featured", "active", "web", "pos", "block"].map((k) => [
            k,
            $("#" + k).checked,
          ]),
        ),
      },
    });
  } catch (e) {
    alert(e.message || "Confira os complementos");
  }
}
function report(src = hist || s) {
  let all = merged(src),
    paid = all.filter((o) => o.paid && period(o.paid)),
    cancelled = all.filter((o) => o.status === "Cancelado" && period(o.at)),
    moves = src.cash.flatMap((c) =>
      c.moves.filter((m) => m.reason && period(m.at)),
    ),
    cents = (a, f) => a.reduce((x, o) => x + (f(o) || 0), 0),
    total = 0,
    methods = new Map(),
    items = new Map(),
    channels = new Map(),
    add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  for (let o of paid) {
    total += o.total;
    add(channels, o.type, o.total);
    Object.entries(o.pay).forEach(([k, x]) => add(methods, k, x));
    o.items.forEach((i) => add(items, i.name, i.qty));
  }
  return {
    vendas: money(total),
    pedidosPagos: paid.length,
    ticket: money(total / (paid.length || 1)),
    descontos: money(cents(paid, (o) => o.discount)),
    acrescimos: money(cents(paid, (o) => o.extra)),
    taxasEntrega: money(cents(paid, (o) => o.fee)),
    cancelados: cancelled.length,
    valorCancelado: money(cents(cancelled, (o) => o.total)),
    suprimentos: money(cents(moves, (m) => (m.withdraw ? 0 : m.value))),
    sangrias: money(cents(moves, (m) => (m.withdraw ? m.value : 0))),
    emAbertoSemRecebimento: all.filter(
      (o) => !o.paid && live(o) && period(o.at),
    ).length,
    metodosCentavos: [...methods],
    canaisCentavos: [...channels],
    produtos: [...items].sort((a, b) => b[1] - a[1]),
    caixas: src.cash.filter((c) => period(c.at)),
  };
}
function download() {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json(report())]));
  a.download = "relatorio.json";
  a.click();
}
refresh(true);
if (admin)
  setInterval(() => {
    if (s?.role) refresh();
  }, 8000);
let csv, revision;
async function preview(input) {
  try {
    csv = await input.files[0].text();
    let r = await api("preview", { csv });
    revision = r.revision;
    show(
      "<h2>86 produtos conferidos</h2>" +
        pretty(r.changes) +
        (r.changes.length
          ? btn("Aplicar alterações", "act('import',{csv,confirm:revision})")
          : "Sem alterações"),
    );
  } catch (e) {
    alert(e.message);
  }
}
function team() {
  show(
    "<h2>Equipe</h2>" +
      pretty(s.staff) +
      "Use o mesmo nome para alterar o acesso. Senha vazia mantém a atual." +
      field("staffName", "Usuário") +
      field("staffPw", "Senha de 12 caracteres ou mais", "", "password") +
      sel("staffRole", ["garcom", "cozinha", "caixa", "gerente", "admin"]) +
      sel("enabled", ["Ativo", "Desativado"]) +
      btn(
        "Salvar acesso",
        "act('staff',{name:v('staffName'),password:v('staffPw'),role:v('staffRole'),enabled:v('enabled')==='Ativo'})",
      ),
  );
}
async function photo(input) {
  try {
    let img = await createImageBitmap(input.files[0]),
      c = document.createElement("canvas"),
      scale = Math.min(1, 1200 / Math.max(img.width, img.height));
    c.width = img.width * scale;
    c.height = img.height * scale;
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    let r = await api("upload", {
      image: c.toDataURL("image/webp", 0.84).split(",")[1],
    });
    $("#ph").value = r.url;
    alert("Foto enviada. Salve o produto.");
  } catch (e) {
    alert(e.message);
  }
}

function setupForm() {
  show(
    "<h2>Criar administrador</h2><p>Use o código de uso único disponível no banco da Doce Lu.</p>" +
      field("code", "Código", "", "password") +
      field("owner", "Usuário") +
      field("pwd", "Senha com pelo menos 12 caracteres", "", "password") +
      btn("Criar acesso", "setupOwner()", "gold"),
  );
}
async function setupOwner() {
  try {
    let name = v("owner"),
      password = v("pwd");
    await api("setup", { name, password, code: v("code") });
    d.close();
    await refresh(true);
  } catch (e) {
    alert(e.message);
  }
}

async function signIn() {
  try {
    await api("login", { name: v("user"), password: v("pass") });
    loginError = "";
  } catch (e) {
    loginError = e.message;
  }
  await refresh(true);
}
// Remove credenciais guardadas por versões anteriores do painel.
sessionStorage.removeItem("doceAuth");

// ---------- Mesas (garçom) ----------
const tableOrder = (t) => s.orders.find((o) => live(o) && o.table === t),
  minutes = (t) => Math.max(0, Math.round((Date.now() - Date.parse(t)) / 6e4));
function tableTile(t, j) {
  let o = tableOrder(t),
    ready = o?.items.filter((i) => i.st === "Pronto").length,
    kind = !o ? "free" : o.bill ? "bill" : ready ? "ready" : "busy";
  return (
    '<button class="table ' +
    kind +
    '" onclick="mesa(' +
    j +
    ')"><b>' +
    esc(t) +
    "</b>" +
    (!o
      ? "Livre"
      : money(o.total) +
        "<small>" +
        minutes(o.at) +
        " min · " +
        esc(o.status) +
        "</small>" +
        (ready ? "<small>● " + ready + " pronto(s) para servir</small>" : "") +
        (o.bill ? "<small>Conta pedida</small>" : "")) +
    "</button>"
  );
}
function openTable(t) {
  tableSel = t;
  d.open && d.close();
  go("PDV");
}
function mesa(j) {
  let t = h.tables[j],
    o = tableOrder(t);
  if (!o) return openTable(t);
  let id = o.id,
    staff = s.role !== "garcom",
    ready = o.items.some((i) => i.st === "Pronto"),
    cashOpen = s.cash.some((x) => x.who === s.who && !x.closed);
  show(
    "<h2>" +
      esc(t) +
      " · " +
      money(o.total) +
      "</h2><p>Pedido #" +
      id +
      " · aberta há " +
      minutes(o.at) +
      " min · " +
      esc(o.status) +
      (o.bill ? " · <b>Conta pedida</b>" : "") +
      "</p>" +
      o.items
        .map(
          (i, k) =>
            line(i) +
            "<small>" +
            (i.round ? "Rodada " + i.round + " · " : "") +
            esc(i.st || "") +
            "</small>" +
            (staff || (i.st === "Novo" && o.status === "Novo")
              ? btn("Cancelar item", "voidItem(" + id + "," + k + ")")
              : ""),
        )
        .join("") +
      btn("+ Adicionar itens", "openTable(h.tables[" + j + "])", "gold") +
      (ready ? btn("Servido ✓", "act('served',{id:" + id + "})", "gold") : "") +
      (o.bill
        ? btn("Imprimir pré-conta", "receipt(" + id + ",1)")
        : btn(
            "Pedir conta",
            "act('bill',{id:" + id + "}).then(()=>receipt(" + id + ",1))",
          )) +
      btn("Transferir", "transfer(" + id + ")") +
      (cashOpen
        ? btn("Receber e fechar mesa", "pay(" + id + ")", "gold")
        : "<p>Para receber, abra seu caixa.</p>" +
          btn("Abrir meu caixa", "d.close();go('Caixa')")),
  );
}
function voidItem(id, k) {
  let i = order(id).items[k],
    reason = prompt("Motivo para cancelar " + i.qty + " × " + i.name);
  if (reason)
    act("void", { id, index: k, name: i.name, reason: reason.trim() });
}
// Itens do pedido. Na mesa, a cozinha vê só a rodada pendente.
function items(o, kitchen = s.role === "cozinha") {
  let all = o.items,
    pick = all;
  if (kitchen && o.table && all.some((i) => i.st)) {
    pick = all.filter((i) => i.st === "Novo");
    if (!pick.length) pick = all.filter((i) => i.st === "Pronto");
  }
  return (
    pick
      .map(
        (i) =>
          line(i) +
          (i.st
            ? "<small>" +
              (i.round > 1 ? "Rodada " + i.round + " · " : "") +
              esc(i.st) +
              "</small>"
            : ""),
      )
      .join("") +
    (pick.length < all.length
      ? "<small>+ " +
        (all.length - pick.length) +
        " item(ns) de rodadas anteriores</small>"
      : "")
  );
}

// ---------- Cardápio ----------
function toggleProduct(id) {
  let p = prod(id);
  act("avail", { id, active: !p.active });
}
const reais = (c) => (c / 100).toFixed(2).replace(".", ",");
function groupsText(gs = []) {
  return gs
    .map(
      (g) =>
        g.name +
        " (" +
        g.min +
        "-" +
        g.max +
        "): " +
        g.options
          .map(
            (o) =>
              o.name +
              (o.price ? " +" + reais(o.price) : "") +
              (o.active === false ? " (indisponível)" : ""),
          )
          .join(", "),
    )
    .join("\n");
}
function parseGroups(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      let m = l.match(/^(.+?)\s*\((\d+)\s*-\s*(\d+)\)\s*:\s*(.+)$/);
      if (!m) throw Error("Confira os complementos: " + l);
      return {
        name: m[1].trim(),
        min: +m[2],
        max: +m[3],
        // Vírgula seguida de número é decimal do preço (+3,00), não separador.
        options: m[4].split(/,(?!\d)/).map((x) => {
          let off = /\(indispon[ií]vel\)/i.test(x),
            y = x.replace(/\(indispon[ií]vel\)/i, "").trim(),
            pm = y.match(/^(.*?)\s*\+\s*(\d+(?:[.,]\d{1,2})?)$/);
          return {
            name: (pm ? pm[1] : y).trim(),
            price: pm
              ? Math.round(parseFloat(pm[2].replace(",", ".")) * 100)
              : 0,
            ...(off ? { active: false } : {}),
          };
        }),
      };
    });
}

// ---------- Configurações ----------
const weekdays = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];
function settings() {
  let w = h.week || ["", "", "", "", "", "", ""],
    check = (k, t) =>
      '<label><input type=checkbox id="' +
      k +
      '" ' +
      (h[k] ? "checked" : "") +
      ">" +
      esc(t) +
      "</label>";
  return (
    "<h3>Funcionamento</h3>" +
    sel("mode", [
      "Automático pelos horários",
      "Aberta agora (manual)",
      "Fechada (manual)",
    ]) +
    "<p>Horários de São Paulo. Vazio = fechado. Exemplo: 08:00-12:00, 14:00-18:00</p>" +
    weekdays.map((t, i) => field("w" + i, t, w[i])).join("") +
    "<h3>Atendimento</h3>" +
    check("pickup", "Retirada no balcão") +
    check("delivery", "Entrega") +
    check("schedule", "Aceitar pedidos agendados") +
    check(
      "autoAccept",
      "Aceitar pedidos do site automaticamente (vão direto para a cozinha)",
    ) +
    '<label>Bairros e taxas (um por linha: Centro = 5,00)<textarea id="zones" rows="3">' +
    esc(
      Object.entries(h.zones || {})
        .map(([k, x]) => k + " = " + reais(x))
        .join("\n"),
    ) +
    "</textarea></label>" +
    field("estimate", "Tempo estimado (ex.: 30 a 45 min)", h.estimate) +
    "<h3>Pagamentos e mesas</h3>" +
    field(
      "methods",
      "Formas de pagamento (separadas por vírgula)",
      (h.methods || []).join(", "),
    ) +
    field(
      "pixInstructions",
      "Instruções do Pix (chave e nome)",
      h.pixInstructions,
    ) +
    field(
      "tables",
      "Mesas (separadas por vírgula)",
      (h.tables || []).join(", "),
    ) +
    "<h3>Contato e vitrine</h3>" +
    field("phone", "Telefone", h.phone) +
    field("whatsapp", "WhatsApp com DDI (ex.: 5511999999999)", h.whatsapp) +
    field("address", "Endereço", h.address) +
    field("message", "Aviso na vitrine", h.message) +
    btn("Salvar configurações", "saveSettings()", "gold") +
    btn("Configuração avançada (JSON)", 'editor("shop",h)')
  );
}
function saveSettings() {
  try {
    let list = (k) =>
        v(k)
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      week = weekdays.map((_, i) => v("w" + i)),
      mode = $("#mode").selectedIndex,
      zones = Object.fromEntries(
        v("zones")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => {
            let m = l.match(/^(.+?)\s*=\s*(\d+(?:[.,]\d{1,2})?)$/);
            if (!m) throw Error("Confira o bairro: " + l);
            return [
              m[1].trim(),
              Math.round(parseFloat(m[2].replace(",", ".")) * 100),
            ];
          }),
      ),
      shop = {
        ...h,
        auto: mode === 0,
        open: mode === 1,
        week,
        hours: week.some(Boolean)
          ? weekdays
              .map((t, i) => (week[i] ? t.slice(0, 3) + " " + week[i] : ""))
              .filter(Boolean)
              .join(" · ")
          : h.hours,
        zones,
        methods: list("methods"),
        tables: list("tables"),
      };
    for (let k of ["pickup", "delivery", "schedule", "autoAccept"])
      shop[k] = $("#" + k).checked;
    for (let k of [
      "estimate",
      "pixInstructions",
      "phone",
      "whatsapp",
      "address",
      "message",
    ])
      shop[k] = v(k);
    act("shop", { shop, before: h });
  } catch (e) {
    alert(e.message);
  }
}
