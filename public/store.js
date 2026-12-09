let shelf = 0;
const shortcuts = [
  [
    "Bolos",
    "cake-slice",
    ["bolos", "bolos no pote", "fatia caseira", "fatias bolo de festa"],
  ],
  [
    "Doces",
    "dessert",
    ["brigadeiros", "doces", "sobremesas", "copos da felicidade"],
  ],
  ["Bebidas", "cup-soda", ["café", "refrigerantes"]],
  ["Salgados", "croissant", ["salgados", "pão na chapa", "café da manhã"]],
];
const icon = (k) =>
  '<svg aria-hidden="true" class="ico"><use href="/icons.svg#' +
  k +
  '"/></svg>';
const tap = (label, action, inside, cls = "") =>
  '<button type="button" aria-label="' +
  esc(label) +
  '" class="' +
  cls +
  '" onclick="' +
  esc(action) +
  '">' +
  inside +
  "</button>";
const titleCase = (x) =>
  x
    .toLocaleLowerCase("pt-BR")
    .replace(
      /(^|\s)(\p{L}+)/gu,
      (_, a, w) =>
        a +
        (["de", "da", "do", "com", "no", "na", "e", "sem"].includes(w) && a
          ? w
          : w[0].toUpperCase() + w.slice(1)),
    );
const brand = () =>
  h.logo != "/logo.jpg"
    ? '<img class="customLogo" src="' + esc(h.logo) + '">'
    : '<div class="wordmark" aria-label="Doce Lu Confeitaria Caseira"><div><span>DO</span><span>CE</span><i></i><span>LU</span></div><sub>CONFEITARIA CASEIRA</sub></div>';
function visit(p, c = "", search = false) {
  d.close();
  page = p;
  cat = c;
  q = "";
  draw();
  scrollTo(0, 0);
  if (search) $("#search").focus();
}
function drawer() {
  show(
    "<h2>" +
      esc(h.name) +
      "</h2>" +
      btn("Cardápio completo", "visit('Cardápio')") +
      btn("Favoritos", "visit('Favoritos')") +
      btn("Minha sacola", "bag()") +
      btn("Informações da loja", "info()"),
  );
}
const wave = (top) =>
  '<svg class="wave ' +
  (top ? "upper" : "lower") +
  '" viewBox="0 0 400 42" preserveAspectRatio="none" aria-hidden="true"><path d="' +
  (top
    ? "M-2 38 C83 -12 142 51 243 24 S356 0 402 6 V-2 H-2Z"
    : "M-2 40 C55 -5 122 45 225 22 S350 -6 402 19 V45 H-2Z") +
  '" fill="' +
  (top ? "#092c20" : "#fff5e9") +
  '" stroke="#e7bc68" stroke-width="2"/></svg>';
function banner() {
  return (
    '<div class="banner">' +
    wave(true) +
    '<div class="copy"><h1>Confeitaria<br>artesanal<br>com muito</h1><div class="script">sabor!</div><svg class="flourish" viewBox="0 0 160 34"><path d="M7 24Q64 1 148 15" /></svg><svg class="love" viewBox="0 0 48 60"><path d="M40 52Q-6 21 9 16Q17 12 25 27C27 -9 50 -2 35 30L24 52"/></svg>' +
    tap(
      "Ver cardápio",
      "visit('Cardápio')",
      "Ver cardápio " + icon("arrow-right"),
      "cta",
    ) +
    "</div>" +
    wave(false) +
    "</div>"
  );
}
function tile(p, mini = false) {
  let name = tidy(p.name),
    price = money(p.price),
    image = p.photo
      ? '<img loading="lazy" alt="" src="' + esc(p.photo) + '">'
      : "";
  return (
    '<div class="' +
    (mini ? "mini" : "rowProduct") +
    '">' +
    tap(
      name,
      "detail(" + p.id + ")",
      image +
        '<div class="copyItem"><div class="pname">' +
        esc(name) +
        "</div>" +
        (mini ? "" : "<small>" + esc(sentence(p.desc)) + "</small>") +
        "<b>" +
        price +
        "</b></div>",
      "openProduct",
    ) +
    controls(p) +
    "</div>"
  );
}
function home() {
  let picks = [46, 83, 24, 48, 42, 29, 84, 17, 23]
    .map(prod)
    .filter((p) => p?.active && p.photo);
  for (let p of s.products)
    if (picks.length < 9 && p.active && p.photo && !picks.includes(p))
      picks.push(p);
  picks = [
    ...new Set([
      ...s.products.filter((p) => p.featured && p.active && p.photo),
      ...picks,
    ]),
  ].slice(0, 9);
  return (
    banner() +
    '<div class="shortcuts">' +
    shortcuts
      .map(([label, k], i) =>
        tap(label, "visit('Cardápio','@" + i + "')", icon(k) + label),
      )
      .join("") +
    '</div><div class="headline"><h2>Nossas Delícias</h2>' +
    tap("Ver todas", "visit('Cardápio')", "Ver todas " + icon("arrow-right")) +
    '</div><div class="slides" onscroll="slideChanged(this)">' +
    [0, 3, 6]
      .filter((i) => picks[i])
      .map(
        (i) =>
          '<div class="trio">' +
          picks
            .slice(i, i + 3)
            .map((p) => tile(p, true))
            .join("") +
          "</div>",
      )
      .join("") +
    '</div><div class="dots">' +
    [0, 3, 6]
      .filter((i) => picks[i])
      .map((_, j) =>
        tap(
          "Página " + (j + 1),
          "slideTo(" + j + ")",
          "",
          "dot" + (j === shelf ? " selected" : ""),
        ),
      )
      .join("") +
    "</div>"
  );
}
function slideTo(i) {
  let box = $(".slides");
  box.scrollTo({ left: i * box.clientWidth, behavior: "smooth" });
}
function slideChanged(box) {
  shelf = Math.round(box.scrollLeft / box.clientWidth);
  document
    .querySelectorAll(".dot")
    .forEach((el, i) => el.classList.toggle("selected", i === shelf));
}
function menu() {
  let cats = [...new Set(s.products.map((p) => p.cat))];
  return (
    "<h1>" +
    page +
    "</h1>" +
    (page === "Cardápio"
      ? "<p>Escolha uma categoria e descubra nossas delícias.</p>"
      : "") +
    '<div class="ribbon">' +
    [
      ["", "Todos"],
      ...shortcuts.map(([l], i) => ["@" + i, l]),
      ...cats.map((c) => [c, titleCase(c)]),
    ]
      .map(([c, l]) => {
        let p = s.products.find((p) => p.photo && matches(p, c));
        return tap(
          l,
          "visit(" + JSON.stringify(page) + "," + JSON.stringify(c) + ")",
          c && p ? pic(p) + esc(l) : icon("layout-grid") + esc(l),
          c === cat ? "chosen" : "",
        );
      })
      .join("") +
    '</div><label class="find">' +
    icon("search") +
    '<input type="search" id="search" aria-label="Buscar produto" placeholder="Buscar no cardápio" value="' +
    esc(q) +
    '"></label><div id="results"></div>'
  );
}
function matches(p, c) {
  return (
    !c ||
    (c.startsWith("@")
      ? shortcuts[+c.slice(1)]?.[2].includes(p.cat)
      : p.cat === c)
  );
}
function results() {
  let groups = new Map();
  for (let p of [...s.products].sort((a, b) => a.rank - b.rank)) {
    if (
      !matches(p, cat) ||
      !norm([p.name, p.cat, p.desc].join(" ")).includes(norm(q)) ||
      (page === "Favoritos" && !fav.includes(p.id))
    )
      continue;
    if (!groups.has(p.cat)) groups.set(p.cat, []);
    groups.get(p.cat).push(p);
  }
  $("#results").innerHTML =
    [...groups]
      .map(
        ([c, ps]) =>
          "<h2>" +
          icon(shortcuts.find((x) => x[2].includes(c))?.[1] || "utensils") +
          esc(titleCase(c)) +
          '</h2><div class="rows">' +
          ps.map((p) => tile(p)).join("") +
          "</div>",
      )
      .join("") ||
    "<p>" +
      (page === "Favoritos"
        ? "Abra um produto e toque em Favoritar para guardá-lo aqui."
        : "Nenhum produto encontrado.") +
      "</p>";
}
function storefront() {
  if (page === "Checkout") return checkoutView();
  main.oninput = main.onchange = null;
  document.body.classList.add("store");
  let first = page === "Loja",
    count = cart.reduce((a, i) => a + i.qty, 0),
    badge = count ? "<sup>" + count + "</sup>" : "";
  main.innerHTML =
    '<header class="' +
    (first ? "forest" : "light") +
    '">' +
    tap(
      first ? "Menu" : "Voltar",
      first ? "drawer()" : "visit('Loja')",
      icon(first ? "menu" : "chevron-left"),
    ) +
    brand() +
    '<div class="tools">' +
    tap("Pesquisar", "visit('Cardápio','',true)", icon("search")) +
    tap("Abrir sacola", "bag()", icon("shopping-cart") + badge) +
    "</div></header>" +
    (first ? home() : menu()) +
    '<div class="status">' +
    tap(
      "Informações da loja",
      "info()",
      '<i class="' +
        (h.open ? "open" : "") +
        '"></i>' +
        (h.open ? "Aberto" : "Fechado · cardápio para consulta") +
        icon("chevron-right"),
    ) +
    esc(h.message) +
    "</div><nav>" +
    [
      ["Início", "house", "visit('Loja')", first],
      ["Cardápio", "layout-grid", "visit('Cardápio')", page === "Cardápio"],
      ["Pedidos", "shopping-bag", "historyView()", false],
      ["Favoritos", "heart", "visit('Favoritos')", page === "Favoritos"],
      ["Perfil", "store", "profile()", false],
    ]
      .map(([l, k, f, on]) =>
        tap(
          l,
          f,
          icon(k) + (l === "Sacola" ? badge : "") + l,
          on ? "current" : "",
        ),
      )
      .join("") +
    "</nav>";
  enhanceHome(first);
  if (first) {
    $(".slides").scrollLeft = shelf * $(".slides").clientWidth;
  } else {
    $("#search").oninput = () => {
      q = v("search");
      results();
    };
    results();
    let el = $(".chosen");
    if (el) el.parentNode.scrollLeft = el.offsetLeft - 22;
  }
}
