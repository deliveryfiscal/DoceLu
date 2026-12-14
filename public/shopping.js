const saved = () => JSON.parse(localStorage.doceProfile || "{}"),
  past = () => JSON.parse(localStorage.doceOrders || "[]");
let draft = {},
  tracking;
function enhanceHome(first) {
  decorate();
  if (first) {
    let area = document.createElement("div");
    area.className = "collections";
    for (let [name, cats] of [
      ["Bolos artesanais", shortcuts[0][2]],
      ["Doces irresistíveis", shortcuts[1][2]],
      ["Para acompanhar seu café", ["café", "pão na chapa", "café da manhã"]],
      ["Hora do almoço", ["cardapio almoço"]],
      ["Salgados", ["salgados"]],
      ["Sobremesas", ["sobremesas"]],
      ["Cafés e bebidas", shortcuts[2][2]],
    ].sort((a, b) => sectionRank(a[0]) - sectionRank(b[0]))) {
      let ps = s.products.filter(
        (p) => cats.includes(p.cat) && p.active && p.photo,
      );
      if (ps.length)
        area.innerHTML +=
          "<h2>" +
          name +
          "</h2>" +
          tap(
            "Ver todos",
            "visit('Cardápio'," +
              JSON.stringify(
                cats.length === 1
                  ? cats[0]
                  : name.startsWith("Bolos")
                    ? "@0"
                    : name.startsWith("Doces")
                      ? "@1"
                      : name.startsWith("Cafés")
                        ? "@2"
                        : "café da manhã",
              ) +
              ")",
            "Ver todos →",
            "allLink",
          ) +
          '<div class="strip">' +
          ps.map((p) => tile(p, true)).join("") +
          "</div>";
    }
    main.append(area);
  }
  if (cart.length)
    main.insertAdjacentHTML(
      "beforeend",
      tap(
        "Ver sacola",
        "bag()",
        icon("shopping-bag") +
          " " +
          cart.reduce((a, i) => a + i.qty, 0) +
          " · Ver sacola · " +
          money(sub()),
        "floating",
      ),
    );
  document.querySelectorAll("nav button").forEach((b) => {
    if (b.textContent === "Perfil")
      b.querySelector("svg").innerHTML =
        '<circle cx="12" cy="7" r="4"/><path d="M4 22v-2a8 8 0 0116 0v2"/>';
  });
}
function notifyBag() {
  let el = $(".floating");
  if (el)
    el.animate(
      [
        { transform: "scale(.94)" },
        { transform: "scale(1.04)" },
        { transform: "scale(1)" },
      ],
      350,
    );
}
function productSheet(p, k) {
  let qty = $("#qty"),
    action = d.querySelector(".gold");
  d.querySelector('[onclick^="favorite"]').classList.add("heartBtn");
  qty.min = 1;
  qty.parentNode.insertAdjacentHTML(
    "afterend",
    '<div class="stepper">' +
      btn("−", "step(-1)") +
      '<strong id="units"></strong>' +
      btn("+", "step(1)") +
      "</div>",
  );
  qty.parentNode.hidden = true;
  function update() {
    let price = p.price;
    p.groups.forEach((g, j) =>
      d
        .querySelectorAll(".g" + j + ":checked")
        .forEach((x) => (price += g.options[x.value].price)),
    );
    $("#units").textContent = qty.value;
    action.textContent = p.active
      ? (k < 0 ? "Adicionar" : "Atualizar") + " · " + money(price * qty.value)
      : "Indisponível";
  }
  qty.oninput = update;
  d.querySelectorAll("input[type=checkbox]").forEach(
    (x) => (x.onchange = update),
  );
  groupHints(p);
  update();
}
function step(n) {
  let x = $("#qty");
  x.value = Math.max(1, +x.value + n);
  x.oninput();
}
function profile() {
  let a = saved();
  show(
    "<h2>Meu perfil</h2><p>Dados salvos apenas neste aparelho. Use em um dispositivo pessoal.</p>" +
      field("nm", "Nome", a.name) +
      field("tel", "Telefone", a.phone, "tel") +
      field("addr", "Endereço principal", a.address) +
      field("alt", "Outro endereço", a.alt) +
      btn("Salvar neste aparelho", "saveProfile()", "gold") +
      btn("Meus pedidos", "historyView()") +
      btn("Favoritos", "visit('Favoritos')") +
      (h.whatsapp
        ? '<a href="https://wa.me/' +
          String(h.whatsapp).replace(/\D/g, "") +
          '">WhatsApp</a>'
        : "") +
      btn("Dados da loja", "info()") +
      btn("Limpar dados locais", "forget()"),
  );
}
function saveProfile() {
  localStorage.doceProfile = json({
    name: v("nm"),
    phone: v("tel"),
    address: v("addr"),
    alt: v("alt"),
  });
  draft = {};
  d.close();
}
function forget() {
  if (!arguments.length)
    return ask("Apagar perfil e histórico deste aparelho?", "forget(true)");
  if (arguments[0] === true) {
    delete localStorage.doceProfile;
    delete localStorage.doceOrders;
    draft = {};
    d.close();
  }
}
function basket() {
  show(
    "<h2>Minha sacola</h2>" +
      (cart.length
        ? cart
            .map(
              (i, k) =>
                "<article>" +
                pic(prod(i.id) || {}) +
                line(i) +
                counter(k) +
                btn("Editar", "detail(" + i.id + "," + k + ")") +
                btn("Remover", "cart.splice(" + k + ",1);changed();basket()") +
                "</article>",
            )
            .join("") +
          btn("Adicionar mais produtos", "d.close()") +
          "<b>Subtotal " +
          money(sub()) +
          "</b>" +
          (!h.open && !h.schedule
            ? "<p>A loja está fechada. Você pode consultar os produtos e montar sua sacola.</p>"
            : "") +
          btn("Continuar para finalizar", "checkout()", "gold")
        : "Sua sacola está vazia."),
  );
}
function rememberOrder(id) {
  localStorage.doceOrders = json(
    [{ id, token, items: cart }, ...past()].slice(0, 50),
  );
  draft = {};
}
function historyView() {
  show(
    '<h2>Meus pedidos</h2><p>Neste aparelho</p><div id="tracking">Consultando…</div>',
  );
  clearInterval(tracking);
  async function poll() {
    if (document.hidden) return;
    if (!d.open || !$("#tracking")) return clearInterval(tracking);
    try {
      let a = past(),
        r = a.length
          ? await api("track", { tokens: a.map((x) => x.token) })
          : { orders: [] };
      if ($("#tracking"))
        $("#tracking").innerHTML =
          r.orders
            .map(
              (o) =>
                "<article><b>#" +
                o.id +
                " · " +
                esc(o.status) +
                timeline(o) +
                "</b>" +
                esc(o.type) +
                " · " +
                money(o.total) +
                a
                  .find((x) => x.id === o.id)
                  .items.map(line)
                  .join("") +
                btn("Pedir novamente", "repeatOrder(" + o.id + ")") +
                "</article>",
            )
            .join("") || "Nenhum pedido neste aparelho.";
    } catch {
      if ($("#tracking"))
        $("#tracking").textContent =
          "Não foi possível atualizar. Tentando novamente…";
    }
  }
  tracking = setInterval(poll, 20000);
  poll();
}
function repeatOrder(id) {
  let items = past().find((x) => x.id === id).items;
  if (
    items.some(
      (i) => !prod(i.id)?.active || prod(i.id).groups.length || i.extras.length,
    )
  )
    return notice(
      "Há itens indisponíveis ou personalizados. Escolha novamente no cardápio.",
    );
  if (!arguments[1])
    return ask(
      "Adicionar com os preços atuais?",
      "repeatOrder(" + id + ",true)",
    );
  else {
    cart.push(...items.map((i) => ({ ...i, price: prod(i.id).price })));
    changed();
    basket();
  }
}
const clean = (x) =>
    x
      .replace(/\bc\\\s*/gi, "com ")
      .replace(/\bs\\\s*/gi, "sem ")
      .replace(/duas dose$/i, "duas doses")
      .replace(/parmessão/gi, "parmesão")
      .replace(/file de peixe á/gi, "filé de peixe à")
      .replace(/virado á/gi, "virado à")
      .replace(/maracuja/gi, "maracujá")
      .replace(/prestigio/gi, "prestígio")
      .replace(/agua mineral/gi, "água mineral")
      .replace(/cafe passado/gi, "café passado")
      .replace(/energetico/gi, "energético")
      .replace(/pisicna/gi, "piscina")
      .replace(/conversantes/gi, "conservantes")
      .replace(/feijoda/gi, "feijoada")
      .replace(/maça\b/gi, "maçã"),
  tidy = (x) => titleCase(clean(x)),
  sentence = (x) =>
    clean(x)
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
function sectionRank(n) {
  let i = (h.sections || []).indexOf(n);
  return i < 0 ? 999 : i;
}
function notice(msg) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  let x = document.createElement("div");
  x.className = "toast";
  x.setAttribute("role", "status");
  x.textContent = msg;
  (d.open ? d : document.body).append(x);
  setTimeout(() => x.remove(), 2100);
}
function ask(msg, fn) {
  show(
    "<h2>" +
      esc(msg) +
      "</h2>" +
      btn("Cancelar", "d.close()") +
      btn("Confirmar", "d.close();" + fn, "gold"),
  );
}
function redraw() {
  let x = scrollY,
    positions = [...document.querySelectorAll(".strip,.ribbon,.slides")].map(
      (e) => e.scrollLeft,
    );
  storefront();
  document
    .querySelectorAll(".strip,.ribbon,.slides")
    .forEach((e, i) => (e.scrollLeft = positions[i] || 0));
  scrollTo(0, x);
}
function counter(k) {
  return (
    '<div class="counter">' +
    tap("Diminuir", "adjust(" + k + ",-1)", "−") +
    cart[k].qty +
    tap("Aumentar", "adjust(" + k + ",1)", "+") +
    "</div>"
  );
}
function controls(p) {
  if (!p.active) return "<small>Indisponível</small>";
  let a = cart.map((x, i) => (x.id === p.id ? i : -1)).filter((i) => i >= 0);
  if (a.length === 1) return counter(a[0]);
  return tap(
    "Adicionar " + tidy(p.name),
    "quick(" + p.id + ")",
    a.length ? "Versões (" + a.length + ")" : icon("plus"),
    "quick",
  );
}
function quick(id) {
  let p = prod(id),
    a = cart.map((x, i) => (x.id === id ? line(x) + counter(i) : "")).join("");
  if (a)
    return show(
      "<h2>Escolha a versão</h2>" +
        a +
        btn("Outra versão", "detail(" + id + ")"),
    );
  if (p.groups.some((g) => g.min > 0)) return detail(id);
  cart.push({
    id,
    name: p.name,
    qty: 1,
    price: p.price,
    options: p.groups.map(() => []),
    extras: [],
    note: "",
  });
  changed();
  notifyBag();
  notice("Adicionado à sacola");
}
function adjust(k, n) {
  let i = cart[k];
  if ((i.qty += n) < 1) cart.splice(k, 1);
  changed();
  if (d.open) basket();
  else notifyBag();
}
function decorate() {
  let el = $(".status");
  if (el) $("header").after(el);
  main.insertAdjacentHTML(
    "beforeend",
    tap("Voltar ao topo", "scrollTo(0,0)", "↑", "up"),
  );
  window.onscroll = () => {
    if ($(".up")) $(".up").hidden = scrollY < 600;
  };
  onscroll();
}
function groupHints(p) {
  p.groups.forEach((g, j) => {
    let title = d.querySelectorAll("h3")[j],
      inputs = [...d.querySelectorAll(".g" + j)],
      update = () =>
        (title.textContent =
          g.name +
          " · " +
          (g.min ? "Obrigatório" : "Opcional") +
          " · " +
          inputs.filter((x) => x.checked).length +
          "/" +
          g.max +
          " · mínimo " +
          g.min);
    inputs.forEach((x) =>
      x.addEventListener("change", () => {
        if (g.max === 1 && x.checked)
          inputs.forEach((y) => {
            if (y !== x) y.checked = false;
          });
        else if (x.checked && inputs.filter((y) => y.checked).length > g.max) {
          x.checked = false;
          notice("Escolha no máximo " + g.max + " em " + g.name);
        }
        update();
        $("#qty").oninput();
      }),
    );
    update();
  });
}
function invalidGroups(p) {
  let j = p.groups.findIndex((g, i) => {
    let n = d.querySelectorAll(".g" + i + ":checked").length;
    return n < g.min || n > g.max;
  });
  d.querySelectorAll("h3")[j]?.scrollIntoView({ block: "center" });
  notice("Confira as quantidades e opções obrigatórias");
}
function timeline(o) {
  if (o.status === "Cancelado")
    return "<p>Pedido cancelado. Consulte a loja para mais informações.</p>";
  let steps = [
    "Novo",
    "Aceito",
    "Em preparo",
    "Pronto",
    ...(o.type === "Entrega" ? ["Saiu para entrega"] : []),
    "Finalizado",
  ];
  return (
    '<ol class="timeline">' +
    steps
      .map(
        (x, i) =>
          '<li class="' +
          (i <= steps.indexOf(o.status) ? "done" : "") +
          '">' +
          (i ? x : "Pedido recebido") +
          "</li>",
      )
      .join("") +
    "</ol>"
  );
}
function success(id, data) {
  let pix = norm(data.method) === "pix" && h.pixInstructions,
    msg =
      "Olá! Fiz o pedido #" +
      id +
      " pelo cardápio (" +
      data.type +
      ", " +
      data.method +
      ", " +
      money(data.expected) +
      ")." +
      (pix ? " Segue o comprovante do Pix." : "");
  show(
    '<div class="co-done"><h2>Pedido recebido!</h2><p class="co-id">Pedido #' +
      id +
      "</p>" +
      data.items.map(line).join("") +
      "<p><b>Total " +
      money(data.expected) +
      "</b>" +
      esc(data.method) +
      " · " +
      esc(data.type) +
      "</p>" +
      (pix
        ? '<div class="co-pix"><small>Pague com Pix</small><p id="pixkey">' +
          esc(h.pixInstructions) +
          "</p>" +
          btn("Copiar dados do Pix", "copyPix()") +
          "</div>"
        : "<p>Pagamento " +
          (norm(data.method) === "pix" ? "com Pix na maquininha, " : "") +
          "na " +
          (data.type === "Entrega" ? "entrega" : "retirada") +
          ".</p>") +
      (h.estimate ? "<p>Tempo estimado: " + esc(h.estimate) + "</p>" : "") +
      (h.whatsapp
        ? '<a class="wa" target="_blank" rel="noopener" href="https://wa.me/' +
          esc(String(h.whatsapp).replace(/\D/g, "")) +
          "?text=" +
          esc(encodeURIComponent(msg)) +
          '">' +
          (pix
            ? "Enviar comprovante no WhatsApp"
            : "Falar com a loja no WhatsApp") +
          "</a>"
        : "") +
      btn("Acompanhar pedido", "historyView()", "gold") +
      "</div>",
  );
}
function copyPix() {
  navigator.clipboard
    ?.writeText(h.pixInstructions)
    .then(() => notice("Dados do Pix copiados"))
    .catch(() => notice("Selecione e copie os dados do Pix"));
}

// ---------- Finalização do pedido (página própria) ----------
// Seções numeradas, barra de progresso e botão que diz o que falta.
// Os campos ficam em "draft": a atualização automática redesenha a página
// sem perder o que foi digitado.
function checkout() {
  d.close();
  page = "Checkout";
  draw();
  scrollTo(0, 0);
}
function coStart() {
  if (draft.ready) return;
  let a = saved();
  draft = {
    phone: a.phone || "",
    name: a.name || "",
    type: a.type || "",
    zone: a.zone || "",
    street: a.street ?? a.address ?? "",
    number: a.number || "",
    complement: a.complement || "",
    ref: a.ref || "",
    method: a.method || "",
    change: "",
    when: "",
    later: false,
    note: "",
    keep: true,
    ...draft,
    ready: true,
  };
}
const coTypes = () => [
    ...(h.pickup ? ["Retirada"] : []),
    ...(h.delivery && Object.keys(h.zones || {}).length ? ["Entrega"] : []),
  ],
  digits = (x) => String(x || "").replace(/\D/g, ""),
  coFee = () => (draft.type === "Entrega" ? h.zones[draft.zone] || 0 : 0);
function coAddress() {
  let a = draft;
  return (
    a.street +
    ", " +
    a.number +
    (a.complement ? " - " + a.complement : "") +
    (a.ref ? " (Ref.: " + a.ref + ")" : "")
  );
}
// Primeira pendência: [passo da barra, id do campo, texto do botão].
function coMissing() {
  let a = draft;
  if (
    ![10, 11].includes(digits(a.phone).length) &&
    !/^55[0-9]{10,11}$/.test(digits(a.phone))
  )
    return [0, "phone", "Informe o WhatsApp com DDD"];
  if (a.name.trim().length > 80)
    return [0, "customer", "Use até 80 caracteres no nome"];
  if (!a.name.trim()) return [0, "customer", "Informe seu nome"];
  if (a.type === "Entrega") {
    if (!a.zone || !Object.hasOwn(h.zones, a.zone))
      return [1, "zone", "Escolha o bairro"];
    if (!a.street.trim() || !a.number.trim())
      return [1, a.street.trim() ? "number" : "street", "Informe rua e número"];
  }
  if (a.type === "Entrega" && coAddress().length > 200)
    return [1, "street", "Resuma o endereço em até 200 caracteres"];
  if (a.later && !(Date.parse(a.when + ":00-03:00") > Date.now()))
    return [1, "when", "Escolha dia e horário"];
  if (!a.method) return [2, "", "Escolha o pagamento"];
  if (norm(a.method) === "dinheiro" && a.change) {
    let c = Math.round(Number(a.change.replace(",", ".")) * 100);
    if (!(c >= sub() + coFee())) return [2, "change", "Confira o troco"];
  }
  return null;
}
function coBlocked() {
  if (!coTypes().length || !h.methods.length)
    return "Pedidos pelo site estão indisponíveis no momento. Fale com a loja.";
  if (!h.open && !h.schedule)
    return (
      "A loja está fechada no momento." +
      (h.hours ? " Funcionamento: " + h.hours + "." : "") +
      " Não é possível finalizar pedidos fora do horário de funcionamento."
    );
  return "";
}
function checkoutView() {
  document.body.classList.add("store");
  if (!cart.length) {
    page = "Loja";
    return storefront();
  }
  coStart();
  let a = draft,
    types = coTypes(),
    blocked = coBlocked(),
    n = 0,
    head = (t, sub) =>
      '<div class="co-head"><span class="co-num">' +
      ++n +
      "</span><div><h2>" +
      t +
      "</h2>" +
      (sub ? "<small>" + sub + "</small>" : "") +
      "</div></div>",
    input = (k, label, val, extra = "") =>
      '<label class="co-field">' +
      label +
      '<input id="' +
      k +
      '" value="' +
      esc(val) +
      '" ' +
      extra +
      "></label>",
    choice = (k, list, cur) =>
      '<div class="co-choice">' +
      list
        .map((x) =>
          tap(
            x,
            "coPick('" + k + "'," + JSON.stringify(x) + ")",
            esc(x),
            x === cur ? "on" : "",
          ),
        )
        .join("") +
      "</div>";
  if (!Object.hasOwn(h.zones || {}, a.zone)) a.zone = "";
  if (!types.includes(a.type)) a.type = types[0] || "";
  if (!h.methods.includes(a.method)) a.method = h.methods[0] || "";
  if (!h.open) a.later = true;
  if (!h.schedule) a.later = false;
  main.innerHTML =
    '<header class="light co-top">' +
    tap(
      "Voltar ao cardápio",
      "visit('Cardápio')",
      icon("chevron-left") + "Cardápio",
      "co-back",
    ) +
    brand() +
    "</header>" +
    '<div class="co-hero"><h1>Finalize seu pedido</h1><p>Comece pelo WhatsApp. Se você já pediu neste aparelho, seus dados aparecem automaticamente.</p></div>' +
    '<ol class="co-steps">' +
    [
      "Contato",
      types.length === 1 ? types[0] : "Receber",
      "Pagamento",
      "Confirmar",
    ]
      .map((t, i) => '<li id="step' + i + '">' + (i + 1) + ". " + t + "</li>")
      .join("") +
    "</ol>" +
    (blocked
      ? '<p class="co-alert" role="alert">' + esc(blocked) + "</p>"
      : !h.open
        ? '<p class="co-alert soft">A loja está fechada agora' +
          (h.hours ? " (funcionamento: " + esc(h.hours) + ")" : "") +
          ". Agende seu pedido para um horário de funcionamento.</p>"
        : "") +
    '<div class="co-card">' +
    head("Seu WhatsApp", "Usamos para falar com você sobre o pedido.") +
    '<div class="co-grid">' +
    input(
      "phone",
      "WhatsApp",
      a.phone,
      'type="tel" inputmode="tel" autocomplete="tel" placeholder="(11) 99999-9999"',
    ) +
    input(
      "customer",
      "Nome",
      a.name,
      'autocomplete="name" placeholder="Seu nome"',
    ) +
    "</div></div>" +
    '<div class="co-card">' +
    head(
      types.length === 1 ? types[0] : "Entrega ou retirada",
      types.length > 1 ? "Escolha como quer receber." : "",
    ) +
    (types.length > 1 ? choice("type", types, a.type) : "") +
    (a.type === "Entrega"
      ? "<h3>Endereço de entrega</h3><small>Escolha o bairro para calcular a taxa.</small>" +
        '<div class="co-grid"><label class="co-field wide">Bairro<select id="zone"><option value="">Selecione</option>' +
        Object.entries(h.zones)
          .map(
            ([z, x]) =>
              '<option value="' +
              esc(z) +
              '"' +
              (z === a.zone ? " selected" : "") +
              ">" +
              esc(z) +
              " · " +
              money(x) +
              "</option>",
          )
          .join("") +
        "</select></label>" +
        input("street", "Rua", a.street, 'autocomplete="address-line1"') +
        input("number", "Número", a.number, 'inputmode="numeric"') +
        input(
          "complement",
          "Complemento",
          a.complement,
          'placeholder="Apto, bloco, casa"',
        ) +
        input("ref", "Ponto de referência", a.ref) +
        "</div>"
      : "<h3>Local de retirada</h3>" +
        (h.estimate
          ? "<small>Tempo estimado: " + esc(h.estimate) + "</small>"
          : "") +
        '<p class="co-place">' +
        icon("store") +
        esc(h.address) +
        "</p>") +
    (h.schedule
      ? "<h3>Quando</h3>" +
        (h.open
          ? '<div class="co-choice">' +
            tap(
              "Agora",
              "coLater(false)",
              "Assim que possível",
              a.later ? "" : "on",
            ) +
            tap("Agendar", "coLater(true)", "Agendar", a.later ? "on" : "") +
            "</div>"
          : "") +
        (a.later
          ? '<label class="co-field">Dia e horário<input id="when" type="datetime-local" value="' +
            esc(a.when) +
            '"></label>' +
            (h.hours
              ? "<small>Funcionamento: " + esc(h.hours) + "</small>"
              : "")
          : "")
      : "") +
    "</div>" +
    '<div class="co-card">' +
    head("Forma de pagamento", "Escolha como deseja pagar.") +
    choice("method", h.methods, a.method) +
    '<div id="payinfo"></div>' +
    "</div>" +
    '<div class="co-card"><h2>Observação do pedido</h2><textarea id="note" maxlength="200" rows="3" placeholder="Ex.: sem açúcar, entregar na portaria, tocar a campainha">' +
    esc(a.note) +
    "</textarea></div>" +
    '<div class="co-card co-sum">' +
    head("Confirmar", "Confira os itens e o total antes de enviar.") +
    "<h2>Seu pedido</h2>" +
    cart
      .map(
        (i) =>
          '<div class="co-line"><div><b>' +
          i.qty +
          "× " +
          esc(tidy(i.name)) +
          "</b><small>" +
          esc([i.extras.join(", "), i.note].filter(Boolean).join(" · ")) +
          "</small></div><span>" +
          money(i.qty * i.price) +
          "</span></div>",
      )
      .join("") +
    tap("Editar sacola", "basket()", "Editar sacola", "co-edit") +
    '<div class="co-line"><span>Subtotal</span><span>' +
    money(sub()) +
    '</span></div><div class="co-line"><span id="feelabel"></span><span id="fee"></span></div>' +
    '<div class="co-total"><span>Total</span><span id="total"></span></div>' +
    '<label class="co-keep"><input type="checkbox" id="keep" ' +
    (a.keep ? "checked" : "") +
    "> Lembrar meus dados neste aparelho</label>" +
    '<button type="button" id="confirm" onclick="sendOrder()"' +
    (blocked ? " disabled" : "") +
    "></button></div>";
  main.oninput = coInput;
  main.onchange = coInput;
  if ($("#when")) {
    let t = new Date(Date.now() + 15 * 6e4 - 3 * 36e5);
    $("#when").min = t.toISOString().slice(0, 16);
  }
  coUpdate();
}
function coPick(k, x) {
  draft[k] = x;
  coRedraw();
}
function coLater(on) {
  draft.later = on;
  coRedraw();
}
function coRedraw() {
  let y = scrollY;
  checkoutView();
  scrollTo(0, y);
}
const coFields = {
  phone: "phone",
  customer: "name",
  zone: "zone",
  street: "street",
  number: "number",
  complement: "complement",
  ref: "ref",
  when: "when",
  change: "change",
  note: "note",
};
function coInput(e) {
  let k = coFields[e.target.id];
  if (k) draft[k] = e.target.value;
  if (e.target.id === "keep") draft.keep = e.target.checked;
  // Mesmo WhatsApp de um pedido anterior neste aparelho: completa os dados.
  let a = saved();
  if (
    k === "phone" &&
    a.phone &&
    digits(a.phone) === digits(draft.phone) &&
    !draft.name.trim()
  ) {
    for (let x of ["name", "street", "number", "complement", "ref", "zone"])
      if (!draft[x])
        draft[x] = (x === "street" ? (a.street ?? a.address) : a[x]) || "";
    coRedraw();
    let el = $("#phone");
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    return;
  }
  coUpdate();
}
function coUpdate() {
  if (!$("#confirm")) return;
  let a = draft,
    fee = coFee(),
    miss = coMissing(),
    step = miss ? miss[0] : 3,
    cash = norm(a.method) === "dinheiro",
    pix = norm(a.method) === "pix";
  [0, 1, 2, 3].forEach((i) => {
    $("#step" + i).className = i < step ? "done" : i === step ? "now" : "";
  });
  $("#feelabel").textContent =
    a.type === "Entrega" ? "Taxa de entrega" : "Retirada";
  $("#fee").textContent =
    a.type === "Entrega"
      ? a.zone
        ? money(fee)
        : "escolha o bairro"
      : "grátis";
  $("#total").textContent = money(sub() + fee);
  let info = $("#payinfo");
  if (info.dataset.m !== a.method + "|" + a.type) {
    info.dataset.m = a.method + "|" + a.type;
    info.innerHTML = cash
      ? '<label class="co-field">Troco para quanto? (deixe vazio se não precisar)<input id="change" inputmode="decimal" placeholder="Ex.: 100,00" value="' +
        esc(a.change) +
        '"></label>'
      : '<p class="co-info">' +
        (pix && h.pixInstructions
          ? "Os dados do Pix aparecem logo após confirmar o pedido."
          : "Pague com " +
            (pix ? "Pix na maquininha" : esc(a.method.toLowerCase())) +
            " na " +
            (a.type === "Entrega" ? "entrega" : "retirada") +
            ".") +
        "</p>";
  }
  let c = $("#confirm"),
    blocked = coBlocked();
  c.className = blocked || miss ? "co-go pending" : "co-go";
  c.textContent = blocked
    ? h.open || h.schedule
      ? "Pedidos indisponíveis"
      : "Loja fechada"
    : miss
      ? miss[2]
      : "Confirmar pedido · " + money(sub() + fee);
}
function sendOrder() {
  let miss = coMissing();
  if (miss) {
    notice(miss[2]);
    let el = miss[1] && $("#" + miss[1]);
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.focus({ preventScroll: true });
    }
    return;
  }
  let a = draft,
    address = a.type === "Entrega" ? coAddress() : "",
    changeFor =
      norm(a.method) === "dinheiro" && a.change
        ? Math.round(Number(a.change.replace(",", ".")) * 100)
        : 0;
  localStorage.doceProfile = json(
    a.keep
      ? {
          ...saved(),
          name: a.name.trim(),
          phone: a.phone.trim(),
          type: a.type,
          method: a.method,
          ...(a.type === "Entrega"
            ? {
                zone: a.zone,
                street: a.street.trim(),
                number: a.number.trim(),
                complement: a.complement.trim(),
                ref: a.ref.trim(),
                address,
              }
            : {}),
        }
      : {},
  );
  if (!a.keep) delete localStorage.doceProfile;
  act("order", {
    type: a.type,
    name: a.name.trim(),
    phone: a.phone.trim(),
    method: a.method,
    zone: a.type === "Entrega" ? a.zone : "",
    address,
    note: a.note.trim(),
    changeFor,
    when: a.later && a.when ? a.when + ":00-03:00" : "",
    expected: sub() + coFee(),
    items: cart,
    key: token,
  });
}
window.addEventListener("popstate", () => {
  if (d.open) d.close();
  else if (!admin) visit(page === "Checkout" ? "Cardápio" : "Loja");
});
document.addEventListener(
  "click",
  (e) => {
    if (!admin && !d.open && e.target.closest("button") && !history.state?.doce)
      history.pushState({ doce: true }, "");
  },
  true,
);
// Mantém a sacola coerente com o cardápio atual: remove itens indisponíveis
// ou com complemento desativado e atualiza preços alterados pela loja.
function reconcile() {
  let changedLines = 0,
    next = cart.filter((i) => {
      let p = prod(i.id);
      if (!p?.active) return !++changedLines;
      let price = p.price,
        ok =
          (i.options || []).length <= p.groups.length &&
          p.groups.every((g, j) => {
            let a = i.options?.[j] || [];
            if (a.length < g.min || a.length > g.max) return false;
            return a.every((l) => {
              let o = g.options[l];
              if (!o || o.active === false) return false;
              price += o.price;
              return true;
            });
          });
      if (!ok) return !++changedLines;
      if (price !== i.price) {
        i.price = price;
        changedLines++;
      }
      return true;
    });
  if (!changedLines) return;
  cart = next;
  token = key();
  save();
  setTimeout(
    () =>
      notice(
        "Sua sacola foi atualizada com os preços e a disponibilidade atuais.",
      ),
    50,
  );
}
setInterval(() => {
  if (!admin && !document.hidden) refresh();
}, 60000);
document.addEventListener("visibilitychange", () => {
  if (!admin && !document.hidden) refresh();
});
