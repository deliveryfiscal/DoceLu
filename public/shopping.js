const saved = () => JSON.parse(localStorage.doceProfile || "{}"),
  past = () => JSON.parse(localStorage.doceOrders || "[]");
let draft = {},
  tracking;
function enhanceHome(first) {
  if (first) {
    let area = document.createElement("div");
    area.className = "collections";
    for (let [name, cats] of [
      ["Bolos artesanais", shortcuts[0][2]],
      ["Doces irresistíveis", shortcuts[1][2]],
      ["Para acompanhar seu café", ["café", "pão na chapa", "café da manhã"]],
      ["Hora do almoço", ["cardapio almoço"]],
      ["Salgados", ["salgados"]],
    ]) {
      let ps = s.products.filter(
        (p) => cats.includes(p.cat) && p.active && p.photo,
      );
      if (ps.length)
        area.innerHTML +=
          "<h2>" +
          name +
          '</h2><div class="strip">' +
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
        icon("shopping-bag") + " Ver sacola · " + money(sub()),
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
  if (confirm("Apagar perfil e histórico deste aparelho?")) {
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
                btn("Editar", "detail(" + i.id + "," + k + ")") +
                btn("Remover", "cart.splice(" + k + ",1);changed();basket()") +
                "</article>",
            )
            .join("") +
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
function checkout() {
  let a = { ...saved(), ...draft };
  show(
    "<h2>Como deseja receber?</h2>" +
      sel("type", [
        ...(h.pickup ? ["Retirada"] : []),
        ...(h.delivery ? ["Entrega"] : []),
      ]) +
      field("phone", "Telefone com DDD", a.phone, "tel") +
      field("customer", "Nome", a.name) +
      '<div id="delivery">Bairro' +
      sel("zone", Object.keys(h.zones)) +
      field("address", "Endereço e número", a.address) +
      (saved().alt
        ? btn("Usar outro endereço", "$('#address').value=saved().alt")
        : "") +
      "</div>" +
      (h.schedule
        ? field(
            "when",
            "Agendar em horário de São Paulo",
            a.when,
            "datetime-local",
          )
        : "") +
      '<b id="total"></b>' +
      btn("Voltar", "basket()") +
      btn("Escolher pagamento", "review()", "gold"),
  );
  for (let k of ["type", "zone"]) {
    if (a[k]) $("#" + k).value = a[k];
    $("#" + k).onchange = fees;
  }
  $("#phone").onchange = () => {
    let x = saved();
    if (
      x.phone &&
      x.phone.replace(/\D/g, "") === v("phone").replace(/\D/g, "")
    ) {
      $("#customer").value = x.name;
      $("#address").value = x.address;
    }
  };
  fees();
}
function review() {
  draft = {
    name: v("customer"),
    phone: v("phone"),
    address: v("address"),
    type: v("type"),
    zone: v("zone"),
    when: $("#when") ? v("when") : "",
  };
  if (
    !draft.name ||
    draft.phone.replace(/\D/g, "").length < 10 ||
    (draft.type === "Entrega" && (!draft.address || !draft.zone)) ||
    (!h.open && !draft.when)
  )
    return alert("Confira contato, atendimento e horário.");
  let total = $("#total").textContent;
  show(
    "<h2>Confira seu pedido</h2>" +
      esc(draft.name + " · " + draft.phone) +
      "<p>" +
      esc(
        draft.type +
          " " +
          (draft.type === "Entrega"
            ? draft.address + " " + draft.zone
            : h.address) +
          " " +
          draft.when,
      ) +
      "</p>" +
      cart.map(line).join("") +
      "<b>" +
      esc(total) +
      "</b><p>Forma de pagamento</p>" +
      sel("method", h.methods) +
      btn("Voltar", "checkout()") +
      btn("Confirmar pedido", "sendOrder()", "gold"),
  );
}
function sendOrder() {
  act("order", {
    ...draft,
    when: draft.when ? draft.when + ":00-03:00" : "",
    items: cart,
    key: token,
    method: v("method"),
  });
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
    return alert(
      "Há itens indisponíveis ou personalizados. Escolha novamente no cardápio.",
    );
  if (confirm("Adicionar à sacola com os preços atuais?")) {
    cart.push(...items.map((i) => ({ ...i, price: prod(i.id).price })));
    changed();
    basket();
  }
}
