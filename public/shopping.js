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
          btn(
            "Continuar para atendimento",
            "checkout()",
            "gold",
            (!h.open && !h.schedule) ||
              !h.methods.length ||
              (!h.delivery && !h.pickup),
          )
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
  show(
    "<h2>Seu pedido foi recebido!</h2><b>Pedido #" +
      id +
      "</b>" +
      data.items.map(line).join("") +
      esc(data.method) +
      " · " +
      money(data.expected) +
      "<p>Pagamento pendente</p>" +
      esc(h.estimate || "") +
      btn("Acompanhar pedido", "historyView()", "gold"),
  );
}
function checkout() {
  let a = { ...saved(), ...draft },
    types = [
      ...(h.pickup ? ["Retirada"] : []),
      ...(h.delivery ? ["Entrega"] : []),
    ];
  show(
    '<h2>Finalizar pedido</h2><div class="modes">' +
      types.map((t) => btn(t, "mode('" + t + "')")).join("") +
      '</div><p id="pickup">' +
      esc(h.address) +
      '</p><div id="shipping">' +
      field("cep", "CEP (opcional)", a.cep) +
      btn("Buscar CEP", "lookup()") +
      "<p>Bairro atendido</p>" +
      '<select id="zone"><option value="">Escolha o bairro</option>' +
      Object.entries(h.zones)
        .map(
          ([z, x]) =>
            '<option value="' +
            esc(z) +
            '">' +
            esc(z) +
            " · entrega " +
            money(x) +
            "</option>",
        )
        .join("") +
      "</select>" +
      field("address", "Rua, número e complemento", a.address) +
      [saved().address, saved().alt]
        .filter(Boolean)
        .map((x) => btn(x, "$('#address').value=" + JSON.stringify(x)))
        .join("") +
      "</div>" +
      esc(h.estimate || "") +
      field("customer", "Nome", a.name) +
      field("phone", "WhatsApp com DDD", a.phone, "tel") +
      (h.schedule
        ? field(
            "when",
            h.open
              ? "Agendar para depois (opcional)"
              : "Loja fechada agora: escolha dia e horário",
            a.when,
            "datetime-local",
          ) + (h.hours ? "<small>Horários: " + esc(h.hours) + "</small>" : "")
        : "") +
      "<h3>Pagamento</h3>" +
      sel("method", h.methods) +
      '<p id="pix"></p><div id="cash">' +
      sel("need", ["Sem troco", "Preciso de troco"]) +
      field("change", "Troco para quanto? (R$)", a.change) +
      '</div><label><input id="keep" type="checkbox"> Lembrar meus dados neste aparelho</label><h3>Confira os itens</h3>' +
      cart.map(line).join("") +
      btn("Editar sacola", "basket()") +
      '<p id="summary"></p>' +
      btn("Confirmar pedido", "sendOrder()", "gold"),
  );
  for (let k of ["zone", "method", "need"])
    if (a[k] && [...$("#" + k).options].some((o) => o.value === a[k]))
      $("#" + k).value = a[k];
  if ($("#when")) {
    let t = new Date(Date.now() + 15 * 6e4 - 3 * 36e5);
    $("#when").min = t.toISOString().slice(0, 16);
  }
  d.oninput = () => {
    if ($("#summary")) quote();
  };
  mode(types.includes(a.type) ? a.type : types[0]);
}
function mode(t) {
  draft.type = t;
  document
    .querySelectorAll(".modes button")
    .forEach((x) => x.classList.toggle("picked", x.textContent === t));
  quote();
}
function quote() {
  for (let k of [
    "zone",
    "address",
    "cep",
    "phone",
    "when",
    "method",
    "need",
    "change",
  ])
    draft[k] = $("#" + k) ? v(k) : "";
  draft.name = v("customer");
  let delivery = draft.type === "Entrega",
    fee = delivery ? h.zones[draft.zone] || 0 : 0,
    cash = norm(draft.method) === "dinheiro";
  $("#shipping").hidden = !delivery;
  $("#pickup").hidden = delivery;
  $("#cash").hidden = !cash;
  $("#change").parentNode.hidden = $("#need").selectedIndex === 0;
  $("#pix").textContent =
    norm(draft.method) === "pix" ? h.pixInstructions || "" : "";
  draft.expected = sub() + fee;
  $("#summary").textContent =
    "Subtotal " +
    money(sub()) +
    " · " +
    (delivery
      ? "Entrega " + (draft.zone ? money(fee) : "a calcular")
      : "Retirada");
  d.querySelector(".gold").textContent =
    "Confirmar pedido • " + money(draft.expected);
}
async function lookup() {
  let cep = v("cep").replace(/\D/g, "");
  if (cep.length !== 8) return notice("Digite os oito números do CEP");
  try {
    let a = await (
      await fetch("https://viacep.com.br/ws/" + cep + "/json/")
    ).json();
    if (a.erro) throw Error();
    $("#address").value = a.logradouro || "";
    $("#zone").value =
      Object.keys(h.zones).find((x) => norm(x) === norm(a.bairro)) || "";
    quote();
    notice(
      draft.zone
        ? "Complete o número e complemento"
        : "Bairro fora da lista. Confira a área atendida.",
    );
  } catch {
    notice("CEP não encontrado. Preencha o endereço manualmente.");
  }
}
function sendOrder() {
  quote();
  let a = draft,
    changeFor =
      norm(a.method) === "dinheiro" && $("#need").selectedIndex
        ? n("change")
        : 0;
  if (!a.name || a.phone.replace(/\D/g, "").length < 10)
    return notice("Informe nome e WhatsApp com DDD");
  if (a.type === "Entrega" && (!a.address || !a.zone))
    return notice("Escolha um bairro atendido e informe o endereço");
  if (
    norm(a.method) === "dinheiro" &&
    $("#need").selectedIndex &&
    !(changeFor >= a.expected)
  )
    return notice("Confira o valor para troco");
  if (!h.open && !a.when) return notice("Escolha um horário disponível");
  if ($("#keep").checked)
    localStorage.doceProfile = json({
      ...saved(),
      name: a.name,
      phone: a.phone,
      address: a.address,
      zone: a.zone,
      type: a.type,
      method: a.method,
    });
  act("order", {
    ...a,
    changeFor,
    when: a.when ? a.when + ":00-03:00" : "",
    items: cart,
    key: token,
  });
}
window.addEventListener("popstate", () => {
  if (d.open) d.close();
  else if (!admin) visit("Loja");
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
