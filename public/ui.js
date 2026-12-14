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
    if (admin) d.oninput = null;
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
  // Formulário do painel alterado e ainda não salvo: a atualização
  // automática não redesenha a tela (não perde o que foi digitado).
  dirty = false,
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
// Uma única estação de impressão. O servidor reserva cada comanda antes do
// envio, inclusive quando há mais de uma aba com o mesmo perfil.
const printerMode =
  admin && new URLSearchParams(location.search).get("impressao") === "1";
let station = "",
  printing = false,
  printerState,
  printError = "",
  testOK = false,
  offered = false;
if (admin) {
  try {
    station = localStorage.doceStation ||= key();
  } catch {}
}
function printerLabel() {
  const p = printerState;
  if (printError) return "Verificar impressão";
  if (!p?.active) return "Impressão";
  if (!p.here) return "Impressão em outro PC";
  if (!printerMode) return "Abrir pelo atalho";
  if (printing) return "Imprimindo…";
  if (p.next?.claimed) return "Conferir #" + p.next.id;
  return p.count ? "Fila: " + p.count : "Impressão ativa";
}
function paintPrinter() {
  const el = $("#printerBtn");
  if (!el) return;
  el.textContent = printerLabel();
  el.classList.toggle(
    "on",
    !!printerState?.here &&
      printerMode &&
      !printError &&
      !printerState?.next?.claimed,
  );
}
function printerMenu() {
  const p = printerState;
  if (!p) return;
  const manager = ["admin", "gerente"].includes(s.role);
  const job = p.next;
  show(
    '<h2 id="printOptions">Impressão automática</h2>' +
      (printError ? '<p role="alert">' + esc(printError) + "</p>" : "") +
      (p.active
        ? "<p>" +
          (p.here ? "Este computador" : "Outro computador") +
          " · " +
          p.count +
          " na fila" +
          (p.last ? " · Último envio #" + p.last : "") +
          "</p>"
        : "<p>Desativada</p>") +
      (!printerMode
        ? '<p>No Windows, defina a impressora térmica como padrão. Extraia o ZIP e execute <b>DoceLu.cmd</b> uma vez. O painel abrirá ao entrar no Windows. Se a sessão expirar, entre novamente.</p><p><a download href="/DoceLu-Impressao.zip">Baixar atalho para Windows</a></p>'
        : "<p>Mantenha o painel aberto e conectado pelo atalho. O teste deve sair na térmica sem pedir confirmação.</p>" +
          btn("Imprimir teste", "testPrinter()", "", printing) +
          (manager && !p.here
            ? btn(
                p.active ? "Transferir para este PC" : "Ativar neste PC",
                "setPrinter('enable')",
                "gold",
                !testOK || !station || printing,
              )
            : "")) +
      (!manager && !p.here
        ? "<p>Um administrador ou gerente pode ativar a estação.</p>"
        : "") +
      (printerMode && p.here && job?.claimed && !printing
        ? "<p>Confira se a comanda #" +
          job.id +
          " saiu antes de reenviar.</p>" +
          btn(
            "Já saiu",
            "resolvePrint('done','" + job.job + "','" + job.claimed + "')",
          ) +
          btn(
            "Reenviar",
            "resolvePrint('retry','" + job.job + "','" + job.claimed + "')",
          )
        : "") +
      (p.active && manager
        ? btn("Desativar", "setPrinter('disable')", "", printing)
        : "") +
      "<p>Entram novos pedidos de preparo, inclusive entregas e rodadas de mesa. Vendas imediatas de balcão continuam com impressão manual.</p>",
  );
}
async function printerAction(action, job, claimed) {
  return api("printer", { station, action, job, claimed });
}
async function setPrinter(action) {
  if (
    action === "enable" &&
    (!printerMode ||
      !testOK ||
      !confirm(
        "O teste saiu na térmica sem janela de confirmação? Ativar a impressão neste PC?",
      ))
  )
    return;
  if (
    action === "disable" &&
    !confirm(
      "Desativar a impressão da loja e retirar os pedidos pendentes da fila?",
    )
  )
    return;
  await resolvePrint(action);
}
async function resolvePrint(action, job, claimed) {
  try {
    await printerAction(action, job, claimed);
    printError = "";
    d.close();
    await refresh(true);
  } catch (e) {
    alert(e.message);
    d.close();
    await refresh(true);
  }
}
async function printSlip(html) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:80mm;height:1px;opacity:0;pointer-events:none;border:0";
  document.body.append(frame);
  let timer;
  try {
    const doc = frame.contentDocument;
    const css = doc.createElement("link");
    css.rel = "stylesheet";
    css.href = "/style.css";
    const loaded = new Promise((ok, fail) => {
      css.onload = ok;
      css.onerror = () => fail(Error("Falha no modelo da comanda."));
      timer = setTimeout(
        () => fail(Error("Tempo esgotado ao preparar a comanda.")),
        15000,
      );
    });
    doc.head.append(css);
    const slip = doc.createElement("dialog");
    slip.open = true;
    slip.innerHTML = html;
    doc.body.append(slip);
    await loaded;
    clearTimeout(timer);
    const img = slip.querySelector("img");
    if (img)
      await Promise.race([
        img.decode(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(Error("Falha ao carregar a logo.")),
            12000,
          );
        }),
      ]);
    clearTimeout(timer);
    await doc.fonts.ready;
    const win = frame.contentWindow;
    await new Promise((ok, fail) => {
      win.onafterprint = ok;
      timer = setTimeout(
        () => fail(Error("Envio sem retorno. Confira a impressora.")),
        60000,
      );
      win.print();
    });
  } finally {
    clearTimeout(timer);
    frame.remove();
  }
}
async function testPrinter() {
  if (printing || !printerMode) return;
  printing = true;
  testOK = false;
  printError = "";
  try {
    await printSlip(
      '<div class="thermal">' +
        brand() +
        '<div class="slipTitle">TESTE DE IMPRESSÃO</div>Doce Lu Bistrô<br>1234567890 · R$ 0,00<br>SEM VALOR FISCAL</div>',
    );
    testOK = true;
  } catch (e) {
    printError = e.message;
  } finally {
    printing = false;
    paintPrinter();
    if (d.open && d.querySelector("#printOptions")) printerMenu();
  }
}
async function checkPrinter(a) {
  if (!a.printer) {
    printerState = null;
    return;
  }
  printerState = a.printer;
  paintPrinter();
  if (!printerMode || printing || !station) return;
  const job = a.printer.next;
  if (!job || job.claimed) return;
  printing = true;
  paintPrinter();
  try {
    const claim = await printerAction("take", job.job);
    if (!claim.order) {
      printError = "";
      return;
    }
    job.claimed = claim.claimed;
    await printSlip(slipHTML(claim.order, job.round ? 3 : 0, a));
    await printerAction("done", job.job, claim.claimed);
    printError = "";
  } catch (e) {
    printError = "Confira a comanda #" + job.id + ". " + e.message;
  } finally {
    printing = false;
    paintPrinter();
    if (!printError) setTimeout(() => refresh(), 250);
    else if (!d.open) notice(printError);
  }
}

async function refresh(force = false) {
  try {
    // Sem mudanças no servidor, evita reler o documento completo.
    if (!force && s && revCheck && admin) {
      let r = await api("rev").catch(() => (revCheck = false));
      if (r?.rev === s.rev) {
        if (
          printerMode &&
          printerState?.next &&
          !printing &&
          !printerState.next.claimed
        )
          checkPrinter(s);
        return;
      }
    }
    let a = await api("read", admin ? { station } : {});
    if (admin) checkPrinter(a);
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
          o.connect(soundOut());
          o.start();
          o.stop(audio.currentTime + 0.38);
        }
        document.title = title;
      };
    if (admin && last != null) {
      if (top > last || fresh > lastNew) {
        playOrderSound();
        document.title = "● Novo pedido · Doce Lu";
      }
      if (ready > lastReady) beep("● Pronto para servir · Doce Lu");
    }
    last = Math.max(last ?? 0, top);
    lastNew = fresh;
    lastReady = ready;
    if (
      !force &&
      (d.open ||
        document.activeElement.matches("input,textarea,select") ||
        (admin && dirty && s?.role) ||
        $(".posEditor") ||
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
    if (
      printerMode &&
      !offered &&
      a.printer &&
      (!a.printer.here || a.printer.next?.claimed) &&
      !d.open
    ) {
      offered = true;
      printerMenu();
    }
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
    if (op === "product" && !data.product.id) {
      cat = q = "";
      showArchived = false;
    }
    if (op === "order") {
      if (!admin) rememberOrder(r.id);
      cart = [];
      token = key();
      save();
      page = admin ? (data.table ? "Mesas" : "Pedidos") : "Loja";
      if (admin) {
        posDraft = {};
        tableSel = "";
        dirty = false;
      }
      if (admin && innerWidth >= 768) {
        lastSale = r.id;
        page = "PDV";
        q = cat = filter = channel = "";
        date = end = day(Date.now());
        notice(
          data.posPay
            ? "Venda #" + r.id + " recebida · " + money(data.expected)
            : data.credit
              ? "Pedido #" + r.id + " no crediário de " + data.name
              : "Pedido #" + r.id + " lançado",
        );
      } else if (!admin) success(r.id, data);
      else if (data.table) {
        tableSel = "";
        notice(data.table + ": enviado para a cozinha");
      } else if (data.counterPayment) {
        page = "PDV";
        q = cat = "";
        notice("Venda #" + r.id + " recebida · " + money(data.expected));
      } else {
        tableSel = "";
        filter = channel = "";
        date = end = day(Date.now());
        notice("Pedido #" + r.id + " registrado. Pagamento pendente.");
      }
    }
    await refresh(true);
    if (admin && op === "order") scrollTo(0, 0);
    if (admin && ["shop", "product", "avail"].includes(op))
      notice(op === "shop" ? "Configurações salvas" : "Produto atualizado");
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
  if (p !== "Produtos") showArchived = false;
  page = p;
  q = cat = "";
  draw();
  scrollTo(0, 0);
}
const largePanel = matchMedia("(min-width: 992px)");
let panelStyle;
if (admin) {
  matchMedia("(min-width: 768px)").addEventListener("change", () => {
    if (
      s?.role &&
      !d.open &&
      !dirty &&
      !busy &&
      !document.activeElement.matches("input,select,textarea")
    )
      draw();
  });
}
function draw() {
  if (!admin) return storefront();
  const desktop = innerWidth >= 768;
  const expanded = [
    ...main.querySelectorAll(
      ".ticketActions details[open], #closedOrders[open]",
    ),
  ].map((el) => el.id);
  const railY = $(".rail")?.scrollTop || 0;
  const listY = $("#list")?.scrollTop || 0,
    catsY = $("main aside")?.scrollTop || 0;
  const bagY = $(".basketLines")?.scrollTop || 0;
  if (desktop && !panelStyle) {
    panelStyle = document.createElement("link");
    panelStyle.rel = "stylesheet";
    panelStyle.href = "/admin.css";
    document.head.append(panelStyle);
  }
  if (panelStyle) panelStyle.disabled = !desktop;
  document.documentElement.classList.toggle("backoffice", desktop);
  main.className = "";
  delete main.dataset.page;
  if (admin && !s.role) {
    main.innerHTML =
      "<h1>Equipe Doce Lu</h1>" +
      (loginError ? '<p role="alert">' + esc(loginError) + "</p>" : "") +
      btn("Primeiro acesso", "setupForm()") +
      field("user", "Usuário") +
      field("pass", "Senha", "", "password") +
      btn("Entrar", "signIn()", "gold");
    if (desktop) arrangeLogin();
    else main.insertAdjacentHTML("afterbegin", brand());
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
              "Crediário",
              "Clientes",
              ...(mgr
                ? ["Produtos", "Configurações", "Relatórios", "Auditoria"]
                : []),
            ];
  dirty = false;
  main.innerHTML =
    "<h2>" +
    esc(h.name) +
    " · " +
    esc(s.who) +
    ' <small class="state">' +
    (h.open ? "● Loja aberta" : "○ Loja fechada") +
    (h.auto ? " (automático)" : "") +
    "</small></h2>" +
    tabs
      .map((t) => btn(t, "go('" + t + "')", page === t ? "on" : ""))
      .join("") +
    btn("Sair", "api('logout').finally(()=>location.reload())") +
    (audio?.state === "running"
      ? ""
      : btn("🔔 Ativar som dos alertas", "testOrderSound()", "gold"));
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
      (page === "PDV" && tableSel && innerWidth < 768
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
      $("#list").scrollTop = 0;
    };
    list();
  } else panel();
  if (desktop) {
    arrangeOffice(tabs);
    for (const id of expanded) {
      const el = document.getElementById(id);
      if (el) el.open = true;
    }
    $(".rail").scrollTop = railY;
    if ($("#list")) $("#list").scrollTop = listY;
    if ($("main aside")) $("main aside").scrollTop = catsY;
    if ($(".basketLines")) $(".basketLines").scrollTop = bagY;
  } else {
    main.insertAdjacentHTML(
      "afterbegin",
      brand() +
        (s.printer && printerMode
          ? '<button id="printerBtn" onclick="printerMenu()">' +
            printerLabel() +
            "</button>"
          : ""),
    );
  }
  if (page === "Produtos" && s.role === "admin") {
    const toggle = block(
      "archiveTools",
      btn(
        showArchived ? "Ver produtos" : "Arquivados",
        "showArchived=!showArchived;cat=q='';draw()",
      ),
    );
    ($("#search").closest(".findBar") || $("#search").parentElement).append(
      toggle,
    );
  }
}
function category(i) {
  cat = [...new Set(s.products.map((p) => p.cat))][i - 1] || "";
  list();
  $("#list").scrollTop = 0;
  document
    .querySelectorAll("aside button")
    .forEach((b, j) => b.classList.toggle("on", i === j));
}
function info() {
  show(
    "<h2>" +
      esc(h.name) +
      "</h2><p><b>" +
      (h.open ? "Aberto agora" : "Fechado agora") +
      "</b></p>" +
      [
        h.address,
        h.phone,
        h.hours && "Horários: " + h.hours,
        h.methods.length && "Pagamento: " + h.methods.join(", "),
        [h.pickup && "Retirada", h.delivery && "Entrega"]
          .filter(Boolean)
          .join(" e "),
        h.estimate && "Tempo estimado: " + h.estimate,
      ]
        .filter(Boolean)
        .map((x) => "<p>" + esc(x) + "</p>")
        .join("") +
      (h.whatsapp
        ? '<a class="wa" href="https://wa.me/' +
          esc(String(h.whatsapp).replace(/\D/g, "")) +
          '" target="_blank" rel="noopener">Falar no WhatsApp</a>'
        : ""),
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
          (page === "Produtos" ? !!p.archived === showArchived : !p.archived) &&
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
          (page === "Produtos"
            ? p.archived
              ? "archiveProduct"
              : "editProduct"
            : page === "PDV" && innerWidth >= 768
              ? "posAdd"
              : "detail") +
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
                p.archived ? "Restaurar" : p.active ? "Pausar" : "Reativar",
                (p.archived ? "archiveProduct(" : "toggleProduct(") +
                  p.id +
                  ")",
                p.active ? "" : "gold",
              ) + "</div>"
            : ""),
      )
      .join("") || "Nenhum produto encontrado.";
}
const prod = (id) => s.products.find((p) => p.id === id),
  sub = () => cart.reduce((a, i) => a + i.price * i.qty, 0);
function detail(id, k = -1) {
  const inline = admin && page === "PDV" && !!$(".posBrowse");
  const display = inline
    ? (html) => {
        const browse = $(".posBrowse");
        browse.querySelector(".posEditor")?.remove();
        browse.append(
          block(
            "posEditor",
            btn("Voltar aos produtos", "this.parentElement.remove()") + html,
          ),
        );
      }
    : show;
  let p = prod(id),
    i = cart[k];
  display(
    (inline ? "" : pic(p)) +
      "<h2>" +
      esc(admin ? p.name : tidy(p.name)) +
      "</h2>" +
      esc(admin ? p.desc : sentence(p.desc)) +
      "<b>" +
      money(p.price) +
      "</b>" +
      (inline
        ? ""
        : btn(
            fav.includes(id) ? "♥ Remover favorito" : "♡ Favoritar",
            "favorite(" + id + "," + k + ")",
          )) +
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
function changed(keepIndex) {
  token = key();
  save();
  if (admin) {
    draw();
    const lines = $(".basketLines");
    if (lines && keepIndex == null) lines.scrollTop = lines.scrollHeight;
  } else redraw();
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
function posAdd(id) {
  const p = prod(id);
  if (!p?.active) return alert("Produto pausado. Reative em Produtos.");
  if (p.groups.length) return detail(id);
  const k = cart.findIndex(
    (i) => i.id === id && i.price === p.price && !i.note && !i.extras.length,
  );
  if (k >= 0) return posQty(k, 1);
  if (
    p.block &&
    p.stock != null &&
    p.stock <= cart.filter((i) => i.id === id).reduce((a, i) => a + i.qty, 0)
  )
    return alert("Estoque insuficiente.");
  cart.push({
    id,
    name: p.name,
    qty: 1,
    price: p.price,
    extras: [],
    options: [],
    note: "",
  });
  changed();
}
function posQty(k, by) {
  const i = cart[k],
    p = prod(i.id);
  if (
    by > 0 &&
    (i.qty >= 999 ||
      (p?.block &&
        p.stock != null &&
        cart.filter((x) => x.id === i.id).reduce((a, x) => a + x.qty, 0) >=
          p.stock))
  )
    return alert("Confira a quantidade e o estoque.");
  i.qty += by;
  if (!i.qty) cart.splice(k, 1);
  changed(k);
}
const isCash = (method) => method?.trim().toLowerCase() === "dinheiro";
const cashPart = (pay) =>
  Object.entries(pay || {}).reduce(
    (sum, [m, x]) => sum + (isCash(m) ? x : 0),
    0,
  );
function changeFields(prefix, choice = "", amount = "") {
  return (
    '<div id="' +
    prefix +
    'Cash" hidden><div class="posPair"><label>Precisa de troco?' +
    pick(
      prefix + "Need",
      [
        ["", "Selecione"],
        ["no", "Não"],
        ["yes", "Sim"],
      ],
      choice,
    ) +
    '</label><label id="' +
    prefix +
    'Amount" hidden>Troco para (R$)<input inputmode="decimal" id="' +
    prefix +
    'Tender" value="' +
    esc(amount) +
    '" placeholder="Ex. 50,00"></label></div><small role="status" id="' +
    prefix +
    'Result"></small></div>'
  );
}
function changeInfo(prefix, cash) {
  const select = $("#" + prefix + "Need"),
    input = $("#" + prefix + "Tender");
  const active = cash > 0;
  $("#" + prefix + "Cash").hidden = !active;
  if (!active) {
    select.value = "";
    input.value = "";
  }
  const yes = active && select.value === "yes";
  $("#" + prefix + "Amount").hidden = !yes;
  const tender = yes ? n(prefix + "Tender") : 0;
  const valid =
    !active ||
    select.value === "no" ||
    (yes &&
      /^\d+([,.]\d{1,2})?$/.test(input.value.trim()) &&
      tender > cash &&
      tender < 1e9);
  $("#" + prefix + "Result").textContent = !yes
    ? ""
    : valid
      ? "Troco a devolver " + money(tender - cash)
      : "Informe um valor maior que " + money(cash) + ".";
  return { valid, changeFor: tender };
}
function changeDue(o) {
  const cash = o.paid ? cashPart(o.pay) : o.total;
  return o.changeFor > cash && cash > 0 ? o.changeFor - cash : 0;
}

function bag() {
  if (!admin) return basket();
  const delivery =
    h.delivery &&
    Object.keys(h.zones).length &&
    ["admin", "gerente", "caixa"].includes(s.role);
  show(
    "<h2>Conferir pedido</h2>" +
      (cart.length
        ? "<details " +
          (largePanel.matches ? "" : "open") +
          "><summary>Itens (" +
          cart.reduce((a, i) => a + i.qty, 0) +
          ")</summary>" +
          cart
            .map(
              (i, k) =>
                line(i) +
                btn("Editar", "detail(" + i.id + "," + k + ")") +
                btn("Remover", "cart.splice(" + k + ",1);changed();bag()"),
            )
            .join("") +
          "</details>" +
          "<label>Atendimento" +
          pick(
            "table",
            [
              ["", "Balcão"],
              ...(delivery ? [["delivery", "Entrega"]] : []),
              ...h.tables.map((t, j) => ["t" + j, t]),
            ],
            tableSel ? "t" + h.tables.indexOf(tableSel) : "",
          ) +
          "</label>" +
          '<div id="deliveryFields" hidden><label>Bairro' +
          pick("area", [
            ["", "Selecionar bairro"],
            ...Object.entries(h.zones).map(([k, fee]) => [
              k,
              k + " · " + money(fee),
            ]),
          ]) +
          "</label>" +
          field("streetPos", "Rua, número e complemento") +
          "</div>" +
          field("customer", "Nome (opcional)") +
          field("phone", "Telefone (opcional)") +
          (s.clients.length ? btn("Selecionar cliente", "choose()") : "") +
          "<label>Forma de pagamento" +
          pick("mobileMethod", [
            ["", "Selecione"],
            ...h.methods.map((m) => [m, m]),
            ...(["admin", "gerente", "caixa"].includes(s.role)
              ? [["credit", "Crediário (pagar depois)"]]
              : []),
          ]) +
          "</label>" +
          changeFields("mobile") +
          '<h3 id="posTotal"></h3>' +
          btn("Lançar pedido", "submitOrder()", "gold")
        : "Sua sacola está vazia."),
  );
  if (!cart.length) return;
  const update = () => {
    const ship = v("table") === "delivery";
    $("#deliveryFields").hidden = !ship;
    $("#customer").parentElement.firstChild.nodeValue = ship
      ? "Nome"
      : "Nome (opcional)";
    $("#phone").parentElement.firstChild.nodeValue = ship
      ? "Telefone"
      : "Telefone (opcional)";
    const prior = v("table").startsWith("t")
      ? tableOrder(h.tables[+v("table").slice(1)])
      : null;
    const total =
      sub() + (ship ? h.zones[v("area")] || 0 : 0) + (prior?.total || 0);
    $("#posTotal").textContent = "Total " + money(total);
    const ch = changeInfo("mobile", isCash(v("mobileMethod")) ? total : 0);
    d.querySelector('button[onclick="submitOrder()"]').disabled =
      !v("mobileMethod") || !ch.valid;
  };
  $("#customer").setAttribute("list", "posNames");
  $("#phone").setAttribute("list", "posClients");
  $("#phone").type = "tel";
  $("#posTotal").insertAdjacentHTML("beforebegin", clientLists());
  d.oninput = (e) => {
    if (["phone", "customer"].includes(e.target.id)) {
      const c = findClient(e.target.value, e.target.id);
      if (c) fillClient(c, e.target.id);
    }
    update();
  };
  $("#table").onchange = $("#area").onchange = update;
  update();
}
let posDraft = {},
  lastSale = 0;
function posControls(panel) {
  const cashier = ["admin", "gerente", "caixa"].includes(s.role);
  // Caixa fechado não impede receber: ele abre sozinho com fundo zero.
  const canPay = cashier && h.methods.length;
  const ship = cashier && h.delivery && Object.keys(h.zones).length;
  const input = (id, title, type) => field(id, title, posDraft[id] || "", type);
  const fields = block(
    "posFields",
    '<div class="posPair"><label>Atendimento' +
      pick(
        "table",
        [
          ["", "Balcão"],
          ...(ship ? [["delivery", "Entrega"]] : []),
          ...h.tables.map((t) => ["mesa:" + t, t]),
        ],
        tableSel ? "mesa:" + tableSel : posDraft.table,
      ) +
      "</label>" +
      '<label>Telefone<input type="tel" id="phone" list="posClients" placeholder="Buscar cliente" value="' +
      esc(posDraft.phone) +
      '"></label></div>' +
      clientLists() +
      '<div class="posPair">' +
      input("customer", "Nome") +
      input("posNote", "Observação") +
      "</div>" +
      '<div id="deliveryFields" hidden><label>Bairro' +
      pick(
        "area",
        [
          ["", "Selecione"],
          ...Object.entries(h.zones).map(([n, v]) => [n, n + " · " + money(v)]),
        ],
        posDraft.area,
      ) +
      "</label>" +
      input("streetPos", "Rua, número e complemento") +
      "</div>" +
      '<div id="posPayment"><div class="posPair"><label>Forma de pagamento' +
      pick(
        "settle",
        [
          ["", "Selecione"],
          ...h.methods.map((m) => ["pay:" + m, m]),
          ...(canPay ? [["split", "Dividir pagamento"]] : []),
          ...(cashier ? [["credit", "Crediário (pagar depois)"]] : []),
        ],
        posDraft.settle,
      ) +
      '</label><label id="timing">Pedido' +
      pick(
        "collect",
        [
          ["later", "Enviar à cozinha"],
          ["now", "Entregar agora"],
        ],
        posDraft.collect,
      ) +
      "</label></div>" +
      '<div id="posSplit" hidden>' +
      h.methods.map((m, j) => input("split" + j, m)).join("") +
      "</div>" +
      changeFields("pos", posDraft.posNeed, posDraft.posTender) +
      '<details id="adjust" ' +
      (posDraft.adjust ? "open" : "") +
      '><summary>Desconto ou acréscimo</summary><div class="posPair">' +
      input("posDiscount", "Desconto (R$)") +
      input("posExtra", "Acréscimo (R$)") +
      "</div></details></div>" +
      (cashier && !canPay
        ? "<small>Sem forma de pagamento cadastrada. Pedido a receber.</small>"
        : ""),
  );
  const foot = block(
    "posFooter",
    '<div id="posTotal"></div><small id="posHint"></small>' +
      btn("Lançar pedido", "submitPos()", "gold"),
  );
  panel.append(fields, foot);
  const update = () => {
    const delivery = v("table") === "delivery",
      table = v("table").startsWith("mesa:");
    tableSel = table ? v("table").slice(5) : "";
    $("#deliveryFields").hidden = !delivery;
    const canCollect = canPay && !table;
    const splitOption = $('#settle option[value="split"]');
    if (splitOption) splitOption.disabled = !canCollect;
    const creditOption = $('#settle option[value="credit"]');
    if (creditOption) creditOption.disabled = table;
    if (!canCollect && ["split", "credit"].includes(v("settle")))
      $("#settle").value = "";
    const credit = v("settle") === "credit";
    $("#timing").hidden = !canCollect || v("settle") === "split";
    const paid =
      !credit &&
      canCollect &&
      (v("collect") === "now" || v("settle") === "split") &&
      v("settle");
    const method = credit ? "" : v("settle").slice(4);
    $("#posSplit").hidden = paid !== "split";
    $("#adjust").hidden = !paid;
    const fee = delivery ? h.zones[v("area")] || 0 : 0;
    const total =
      sub() +
      fee +
      (table ? tableOrder(tableSel)?.total || 0 : 0) +
      (paid ? n("posExtra") - n("posDiscount") : 0);
    const valid =
      Number.isSafeInteger(total) &&
      total >= 0 &&
      (!paid || (n("posExtra") >= 0 && n("posDiscount") >= 0));
    const split = Object.fromEntries(
      h.methods.map((m, j) => [m, n("split" + j)]),
    );
    const change = changeInfo(
      "pos",
      paid === "split" ? cashPart(split) : isCash(method) ? total : 0,
    );
    const rest = total - Object.values(split).reduce((a, b) => a + b, 0);
    const invalidSplit =
      paid === "split" &&
      (rest !== 0 || Object.values(split).some((x) => !(x >= 0)));
    $("#posTotal").textContent = "Total " + (valid ? money(total) : "—");
    $("#posHint").textContent = !valid
      ? "Confira os valores."
      : invalidSplit
        ? rest > 0
          ? "Falta " + money(rest)
          : "Confira a divisão do pagamento."
        : table
          ? "Adicionar à conta de " + tableSel
          : delivery && !v("area")
            ? "Escolha o bairro para calcular a taxa."
            : (fee ? "Entrega " + money(fee) + " incluída. " : "") +
              (paid
                ? delivery
                  ? "Enviar à cozinha após receber."
                  : "Venda imediata, sem passar pela cozinha."
                : "Enviar à cozinha. O pagamento já entra no caixa.");
    const button = foot.querySelector("button");
    button.textContent = paid
      ? delivery
        ? "Receber e lançar entrega"
        : "Finalizar"
      : "Lançar pedido";
    if (!v("settle"))
      $("#posHint").textContent = h.methods.length
        ? "Selecione a forma de pagamento."
        : "Cadastre uma forma de pagamento em Configurações.";
    else if (!change.valid && !v("posNeed"))
      $("#posHint").textContent = "Informe se precisa de troco.";
    const debtor = v("customer") && v("phone").replace(/\D/g, "").length >= 10;
    if (credit) {
      $("#posHint").textContent = debtor
        ? "Fica no crediário de " + v("customer") + ", para pagar depois."
        : "Crediário: informe nome e telefone do cliente.";
      button.textContent = "Lançar no crediário";
    }
    button.disabled =
      !cart.length ||
      !valid ||
      !!invalidSplit ||
      (!credit && !change.valid) ||
      !v("settle") ||
      (credit && !debtor);
    for (const el of fields.querySelectorAll("input,select"))
      posDraft[el.id] = el.value;
    posDraft.adjust = $("#adjust").open;
    return {
      delivery,
      table,
      paid,
      credit,
      total,
      split,
      method,
      changeFor: credit ? 0 : change.changeFor,
      valid: !button.disabled,
    };
  };
  fields.oninput = (e) => {
    if (e.target.id === "table") {
      $("#collect").value = "later";
      const existing = v("table").startsWith("mesa:")
        ? tableOrder(v("table").slice(5))
        : null;
      $("#settle").value = existing?.method ? "pay:" + existing.method : "";
      $("#posNeed").value = "";
      $("#posTender").value = "";
    }
    if (["phone", "customer"].includes(e.target.id)) {
      const c = findClient(e.target.value, e.target.id);
      if (c) fillClient(c, e.target.id);
    }
    update();
  };
  fields.onchange = update;
  $("#adjust").ontoggle = () => {
    if (fields.isConnected) posDraft.adjust = $("#adjust").open;
  };
  panel.readSale = update;
  update();
}
async function submitPos() {
  if (busy || !cart.length) return;
  if ($(".posEditor")) return notice("Salve o item ou volte aos produtos.");
  const { delivery, paid, credit, total, split, valid, method, changeFor } =
    $(".basketPanel").readSale();
  if (!valid) return;
  const zone = v("area");
  if (
    delivery &&
    (!zone ||
      !v("streetPos") ||
      !v("customer") ||
      v("phone").replace(/\D/g, "").length < 10)
  )
    return alert("Confira bairro, endereço, nome e telefone.");
  const desk = $(".office .desk");
  desk.inert = true;
  if (paid && !ownCash())
    try {
      await api("open", { value: 0 });
    } catch (e) {
      desk.inert = false;
      return alert(e.message);
    }
  act("order", {
    key: token,
    items: cart,
    name: v("customer"),
    phone: v("phone"),
    note: v("posNote"),
    changeFor,
    ...(credit
      ? { credit: true, done: v("collect") === "now" && !delivery }
      : paid
        ? {}
        : { posMethod: method }),
    table: tableSel,
    ...(delivery
      ? { type: "Entrega", address: v("streetPos"), zone, fee: h.zones[zone] }
      : {}),
    ...(paid
      ? {
          posPay: paid === "split" ? split : { [paid.slice(4)]: total },
          expected: total,
          discount: n("posDiscount"),
          extra: n("posExtra"),
        }
      : {}),
  }).finally(() => {
    desk.inert = false;
  });
}
// Clientes cadastrados no PDV: sugestões por telefone e por nome; ao
// reconhecer o cliente, completa nome, telefone e endereço de entrega.
const digitsOf = (x) => String(x || "").replace(/\D/g, "");
function clientLists() {
  const opt = (value, label) =>
    '<option value="' + esc(value) + '">' + esc(label) + "</option>";
  return (
    '<datalist id="posClients">' +
    s.clients
      .filter((c) => c.phone)
      .map((c) => opt(c.phone, c.name))
      .join("") +
    '</datalist><datalist id="posNames">' +
    s.clients.map((c) => opt(c.name, c.phone || "")).join("") +
    "</datalist>"
  );
}
function findClient(text, by) {
  if (by === "phone") {
    const d = digitsOf(text);
    if (d.length < 8) return null;
    return (
      s.clients.find((c) => digitsOf(c.phone) === d) ||
      (d.length >= 10 &&
        s.clients.find((c) => digitsOf(c.phone).endsWith(d.slice(-9)))) ||
      null
    );
  }
  const n = norm(text || "").trim();
  return n.length >= 2
    ? s.clients.find((c) => norm(c.name).trim() === n) || null
    : null;
}
function fillClient(c, from) {
  if (from !== "customer") $("#customer").value = c.name;
  if (from !== "phone" && c.phone) $("#phone").value = c.phone;
  const street = $("#streetPos");
  if (c.address && street && !street.value.trim()) {
    const zone = Object.keys(h.zones).find((z) =>
      c.address.trim().endsWith(" " + z),
    );
    street.value = zone
      ? c.address.trim().slice(0, -zone.length - 1)
      : c.address.trim();
    if (zone && $("#area") && !$("#area").value) $("#area").value = zone;
  }
  const debt = creditOf(c.phone);
  if (debt.total)
    notice(c.name + " tem " + money(debt.total) + " em aberto no crediário");
}
// ---------- Crediário (fiado) ----------
const openCredit = () =>
  s.orders.filter(
    (o) =>
      o.credit && !o.paid && !["Cancelado", "Transferido"].includes(o.status),
  );
function creditOf(phone) {
  const d = digitsOf(phone),
    list = d ? openCredit().filter((o) => digitsOf(o.phone) === d) : [];
  return { list, total: list.reduce((a, o) => a + o.total, 0) };
}
const shortDate = (t) =>
  new Date(t).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
const daysSince = (t) =>
  Math.max(0, Math.floor((Date.now() - Date.parse(t)) / 864e5));
const itemsText = (o) => o.items.map((i) => i.qty + "× " + i.name).join(", ");
function waLink(phone, text) {
  let d = digitsOf(phone);
  if (d.length <= 11) d = "55" + d;
  return "https://wa.me/" + d + "?text=" + encodeURIComponent(text);
}
let creditGroups = [];
function creditPage() {
  const open = openCredit(),
    groups = new Map();
  for (const o of open) {
    const k = digitsOf(o.phone) || norm(o.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  const month = day(Date.now()).slice(0, 7),
    paidMonth = s.orders.filter(
      (o) => o.credit && o.paid && day(o.paid).slice(0, 7) === month,
    ),
    sumOf = (a) => a.reduce((x, o) => x + o.total, 0);
  creditGroups = [...groups.values()]
    .map((a) => ({
      name: a.at(-1).name,
      phone: a.at(-1).phone,
      orders: a.sort((x, y) => x.id - y.id),
      total: sumOf(a),
    }))
    .sort((x, y) => y.total - x.total);
  const shown = creditGroups
    .map((g, j) => [g, j])
    .filter(([g]) => norm(g.name + " " + g.phone).includes(norm(q)));
  const stat = (t, x) => "<div><small>" + t + "</small><b>" + x + "</b></div>";
  const card = ([g, j]) =>
    '<div class="cashPanel creditCard"><div class="cashHead"><div><b>' +
    esc(g.name) +
    "</b><small>" +
    esc(g.phone) +
    " · em aberto desde " +
    shortDate(g.orders[0].at) +
    " (" +
    daysSince(g.orders[0].at) +
    ' dias)</small></div><b class="creditTotal">' +
    money(g.total) +
    '</b></div><table class="t2 cashMoves">' +
    g.orders
      .map(
        (o) =>
          "<tr><td>#" +
          o.id +
          "<small>" +
          shortDate(o.at) +
          "</small></td><td>" +
          esc(itemsText(o)) +
          "<small>" +
          esc(o.type + " · " + o.status) +
          '</small></td><td class="n">' +
          money(o.total) +
          "</td></tr>",
      )
      .join("") +
    '</table><div class="finishPick"><small>Receber tudo com:</small>' +
    h.methods
      .map((m, k) => btn(m, "receiveCredit(" + j + "," + k + ")", "gold"))
      .join("") +
    "</div>" +
    (g.orders.length > 1
      ? "<details><summary>Receber só um pedido</summary>" +
        g.orders
          .map(
            (o) =>
              '<div class="cashRow"><span><b>#' +
              o.id +
              " · " +
              money(o.total) +
              "</b><small>" +
              shortDate(o.at) +
              "</small></span><b></b>" +
              finishBtns(o, "", "Receber #" + o.id) +
              "</div>",
          )
          .join("") +
        "</details>"
      : "") +
    (digitsOf(g.phone).length >= 10
      ? '<a class="wa" target="_blank" rel="noopener" href="' +
        esc(
          waLink(
            g.phone,
            "Olá, " +
              g.name +
              "! Tudo bem? Consta em aberto no crediário da " +
              h.name +
              " o valor de " +
              money(g.total) +
              " (pedido" +
              (g.orders.length > 1 ? "s " : " ") +
              g.orders.map((o) => "#" + o.id).join(", ") +
              "). Obrigado!",
          ),
        ) +
        '">Cobrar no WhatsApp</a>'
      : "") +
    "</div>";
  const recent = s.orders
    .filter((o) => o.credit && o.paid)
    .sort((x, y) => (y.paid > x.paid ? 1 : -1))
    .slice(0, 15);
  return (
    '<div class="stats">' +
    stat("Total a receber", money(sumOf(open))) +
    stat("Clientes devendo", groups.size) +
    stat("Pedidos em aberto", open.length) +
    stat("Recebido no mês", money(sumOf(paidMonth))) +
    "</div>" +
    '<div class="findBar">' +
    field("find", "Buscar cliente (nome ou telefone)", q) +
    btn("Buscar", "q=v('find');draw()") +
    "</div>" +
    '<div class="creditList">' +
    (shown.map(card).join("") ||
      "<p>" +
        (open.length
          ? "Nenhum cliente encontrado na busca."
          : "Nenhum pagamento pendente no crediário. Para vender fiado, escolha Crediário (pagar depois) no PDV.") +
        "</p>") +
    "</div>" +
    (recent.length
      ? '<div class="cashPanel"><h3>Quitados recentemente</h3><table class="t2 cashMoves">' +
        recent
          .map(
            (o) =>
              "<tr><td>" +
              shortDate(o.paid) +
              "</td><td>#" +
              o.id +
              " · " +
              esc(o.name) +
              "<small>" +
              esc(o.method) +
              '</small></td><td class="n in">' +
              money(o.total) +
              "</td></tr>",
          )
          .join("") +
        "</table></div>"
      : "")
  );
}
async function receiveCredit(j, k) {
  const g = creditGroups[j],
    method = h.methods[k];
  if (busy || !g || !method) return;
  busy = true;
  let done = 0;
  try {
    if (!ownCash()) await api("open", { value: 0 });
    for (const o of g.orders) {
      await api("pay", {
        id: o.id,
        pay: { [method]: o.total },
        discount: o.discount || 0,
        extra: o.extra || 0,
        changeFor: 0,
      });
      done++;
    }
    notice(g.name + ": " + money(g.total) + " recebido em " + method);
  } catch (e) {
    alert(
      (done ? done + " pedido(s) recebidos. " : "") +
        "Não foi possível concluir: " +
        e.message,
    );
  } finally {
    busy = false;
    await refresh(true);
  }
}
// ---------- Clientes ----------
function clientStats(orders) {
  const valid = orders.filter(
      (o) => !["Cancelado", "Transferido"].includes(o.status),
    ),
    month = day(Date.now()).slice(0, 7),
    items = new Map(),
    methods = new Map(),
    types = new Map(),
    add = (m, k, x) => m.set(k, (m.get(k) || 0) + x),
    top = (m) => [...m].sort((a, b) => b[1] - a[1]);
  for (const o of valid) {
    o.items.forEach((i) => add(items, i.name, i.qty));
    add(methods, o.method || "—", 1);
    add(types, o.type, 1);
  }
  const spent = valid.reduce((a, o) => a + o.total, 0);
  return {
    count: valid.length,
    month: valid.filter((o) => day(o.at).slice(0, 7) === month).length,
    spent,
    ticket: valid.length ? spent / valid.length : 0,
    first: valid[0]?.at,
    last: valid.at(-1)?.at,
    cancelled: orders.length - valid.length,
    items: top(items),
    method: top(methods)[0]?.[0],
    type: top(types)[0]?.[0],
  };
}
function clientRows() {
  const byPhone = new Map(),
    byName = new Map();
  for (const o of s.orders) {
    const d = digitsOf(o.phone);
    if (d) (byPhone.get(d) || byPhone.set(d, []).get(d)).push(o);
    else if (o.name)
      (
        byName.get(norm(o.name)) ||
        byName.set(norm(o.name), []).get(norm(o.name))
      ).push(o);
  }
  const list = s.clients
    .map((c, j) => [c, j])
    .filter(([c]) => norm(c.name + " " + c.phone).includes(norm(q)))
    .sort(([a], [b]) => a.name.localeCompare(b.name, "pt-BR"));
  return (
    "<p>" +
    s.clients.length +
    " cliente(s) cadastrados. Toque para ver a ficha completa.</p>" +
    (list
      .map(([c, j]) => {
        const a =
            (digitsOf(c.phone)
              ? byPhone.get(digitsOf(c.phone))
              : byName.get(norm(c.name))) || [],
          st = clientStats(a),
          debt = creditOf(c.phone).total;
        return (
          '<button class="row clientRow" onclick="clientView(' +
          j +
          ')"><b>' +
          esc(c.name) +
          (debt
            ? ' <span class="debt">Crediário ' + money(debt) + "</span>"
            : "") +
          "</b><small>" +
          esc(
            [
              c.phone,
              st.count
                ? st.count +
                  (st.count === 1 ? " pedido" : " pedidos") +
                  " recentes · último " +
                  shortDate(st.last)
                : "",
            ]
              .filter(Boolean)
              .join(" · "),
          ) +
          "</small></button>"
        );
      })
      .join("") || "<p>Nenhum cliente encontrado.</p>")
  );
}
function clientView(j) {
  const c = s.clients[j];
  if (!c) return;
  show(
    '<div class="clientHead"><h2>' +
      esc(c.name) +
      "</h2><p>" +
      esc([c.phone, c.address].filter(Boolean).join(" · ")) +
      "</p>" +
      (c.note ? "<p><i>" + esc(c.note) + "</i></p>" : "") +
      btn("Editar cadastro", "client(" + j + ")") +
      (digitsOf(c.phone).length >= 10
        ? '<a class="wa" target="_blank" rel="noopener" href="' +
          esc(waLink(c.phone, "Olá, " + c.name + "!")) +
          '">WhatsApp</a>'
        : "") +
      '</div><div id="cprofile">Carregando pedidos…</div>',
  );
  const render = (orders) => {
    if (!$("#cprofile")) return;
    orders = orders.slice().sort((a, b) => a.id - b.id);
    const st = clientStats(orders),
      debt = creditOf(c.phone),
      stat = (t, x) => "<div><small>" + t + "</small><b>" + x + "</b></div>";
    $("#cprofile").innerHTML = orders.length
      ? '<div class="stats">' +
        stat("Pedidos", st.count) +
        stat("Pedidos este mês", st.month) +
        stat("Total gasto", money(st.spent)) +
        stat("Ticket médio", money(Math.round(st.ticket))) +
        stat(
          "Último pedido",
          st.last
            ? shortDate(st.last) + " · há " + daysSince(st.last) + " dia(s)"
            : "—",
        ) +
        stat(
          "Cliente desde",
          st.first ? shortDate(st.first) + "/" + st.first.slice(0, 4) : "—",
        ) +
        stat("Pagamento preferido", esc(st.method || "—")) +
        stat("Atendimento preferido", esc(st.type || "—")) +
        stat("Crediário em aberto", money(debt.total)) +
        (st.cancelled ? stat("Cancelados", st.cancelled) : "") +
        "</div>" +
        "<h3>Itens mais pedidos</h3>" +
        (st.items.length
          ? '<table class="t2">' +
            st.items
              .slice(0, 8)
              .map(
                ([k, x]) =>
                  "<tr><td>" +
                  esc(k) +
                  '</td><td class="n">' +
                  x +
                  " un.</td></tr>",
              )
              .join("") +
            "</table>"
          : "<p>—</p>") +
        "<h3>Pedidos</h3>" +
        '<table class="t2 cashMoves">' +
        orders
          .slice()
          .reverse()
          .map(
            (o) =>
              "<tr><td>#" +
              o.id +
              "<small>" +
              shortDate(o.at) +
              "</small></td><td>" +
              esc(itemsText(o)) +
              "<small>" +
              esc(
                [
                  o.type,
                  o.status,
                  o.credit && !o.paid ? "Crediário em aberto" : o.method,
                ]
                  .filter(Boolean)
                  .join(" · "),
              ) +
              '</small></td><td class="n">' +
              money(o.total) +
              "</td></tr>",
          )
          .join("") +
        "</table>"
      : "<p>Nenhum pedido encontrado para este cliente.</p>";
  };
  const local = () =>
    s.orders.filter((o) =>
      digitsOf(c.phone)
        ? digitsOf(o.phone) === digitsOf(c.phone)
        : norm(o.name) === norm(c.name),
    );
  if (!c.phone) return render(local());
  api("history", { phone: c.phone })
    .then((r) => {
      extra = r.orders;
      const m = new Map(r.orders.map((o) => [o.id, o]));
      for (const o of local()) m.set(o.id, o);
      render([...m.values()]);
    })
    .catch(() => render(local()));
}
function choose() {
  let t = (prompt("Telefone ou nome do cliente") || "").trim(),
    digits = t.replace(/\D/g, ""),
    c = t
      ? s.clients.find(
          (x) =>
            (digits.length >= 8 &&
              x.phone.replace(/\D/g, "").endsWith(digits)) ||
            norm(x.name).includes(norm(t)),
        )
      : null;
  if (t && !c) alert("Cliente não encontrado");
  if (c) {
    $("#customer").value = c.name;
    $("#phone").value = c.phone;
  }
}
function submitOrder() {
  if (!v("mobileMethod")) return alert("Selecione a forma de pagamento.");
  const ship = v("table") === "delivery",
    zone = v("area");
  if (
    ship &&
    (!zone ||
      !v("streetPos") ||
      !v("customer") ||
      v("phone").replace(/\D/g, "").length < 10)
  )
    return alert("Confira bairro, endereço, nome e telefone.");
  const credit = v("mobileMethod") === "credit";
  if (credit && v("table").startsWith("t"))
    return alert("Crediário não vale para mesa.");
  if (credit && (!v("customer") || v("phone").replace(/\D/g, "").length < 10))
    return alert("Crediário: informe nome e telefone do cliente.");
  act("order", {
    key: token,
    items: cart,
    name: v("customer"),
    phone: v("phone"),
    ...(credit ? { credit: true } : { posMethod: v("mobileMethod") }),
    changeFor: v("mobileNeed") === "yes" ? n("mobileTender") : 0,
    table: v("table").startsWith("t") ? h.tables[+v("table").slice(1)] : "",
    ...(ship
      ? { type: "Entrega", address: v("streetPos"), zone, fee: h.zones[zone] }
      : {}),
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
        ? "<label>Situação" +
          pick(
            "filter",
            [
              ["", "Todas"],
              ...[
                "Novo",
                "Aceito",
                "Em preparo",
                "Pronto",
                "Saiu para entrega",
                "Finalizado",
                "Cancelado",
              ].map((x) => [x, x]),
            ],
            filter,
          ) +
          "</label><label>Atendimento" +
          pick(
            "channel",
            [
              ["", "Todos"],
              ...["Mesa", "Balcão", "Retirada", "Entrega"].map((x) => [x, x]),
            ],
            channel,
          ) +
          "</label>"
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
  if (page === "Pedidos" && s.role !== "garcom") html += soundBar();
  if (page === "Pedidos") {
    const orders = merged(past ? src : s)
      .reverse()
      .filter(
        (o) =>
          (live(o) || period(o.at)) &&
          (!filter || o.status === filter) &&
          norm(o.type).includes(norm(channel)),
      );
    html +=
      innerWidth >= 768
        ? orderBoard(orders)
        : orders.map((o) => card(o)).join("") ||
          "<p>Nenhum pedido neste filtro.</p>";
  }
  if (page === "Mesas")
    html += h.tables.length
      ? "<p>Toque na mesa para lançar, servir, pedir a conta ou receber.</p>" +
        '<div class="tables">' +
        h.tables.map(tableTile).join("") +
        "</div>"
      : "<p>Nenhuma mesa cadastrada. A gerência cadastra em Configurações.</p>";
  if (page === "Caixa") html += cashPage();
  if (page === "Crediário") html += creditPage();
  if (page === "Clientes")
    html +=
      field("find", "Nome ou telefone", q) +
      btn("Buscar", "q=v('find');draw()") +
      btn("Cadastrar", "client(-1)") +
      clientRows();
  if (page === "Configurações") html += settings();
  if (page === "Configurações" && s.role === "admin")
    html += btn("Equipe", "team()");
  if (page === "Auditoria" && src?.log) html += audit(src.log);
  if (page === "Relatórios" && src?.orders)
    html +=
      "<p>Vendas pela data do recebimento, líquidas de descontos, incluindo taxas e acréscimos. Cancelamentos pela data do pedido.</p>" +
      reportView(report(src)) +
      btn("Imprimir", "window.print()") +
      btn("Exportar JSON", "download()");
  main.innerHTML += html;
  dirty = false;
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
// A etapa visual agrupa situações, sem alterar os estados do caixa e da cozinha.
const lanes = [
  ["Em análise", "bell", ["Novo"], "Aguardando novos pedidos"],
  [
    "Em produção",
    "clock",
    ["Aceito", "Em preparo"],
    "Nenhum pedido em produção",
  ],
  [
    "Pronto para entrega",
    "check",
    ["Pronto", "Saiu para entrega"],
    "Nenhum pedido pronto",
  ],
];
function orderBoard(orders) {
  const closed = orders.filter((o) => !live(o));
  const stages = lanes
    .map(([title, icon, statuses, empty], index) => {
      if (filter && !statuses.includes(filter)) return "";
      const queue = orders.filter((o) => statuses.includes(o.status)).reverse();
      return (
        '<div class="lane lane-' +
        index +
        '"><h3>' +
        lineIcon(icon) +
        title +
        "<span>" +
        queue.length +
        "</span></h3>" +
        (queue.map((o) => card(o, "board")).join("") ||
          '<p class="laneEmpty">' + empty + "</p>") +
        "</div>"
      );
    })
    .join("");
  const archive =
    '<div class="tickets">' + closed.map((o) => card(o)).join("") + "</div>";
  if (!stages)
    return closed.length ? archive : "<p>Nenhum pedido neste filtro.</p>";
  return (
    '<div class="orderBoard">' +
    stages +
    "</div>" +
    (closed.length
      ? '<details id="closedOrders"><summary>Encerrados no período (' +
        closed.length +
        ")</summary>" +
        archive +
        "</details>"
      : "")
  );
}
function boardActions(o) {
  const cook = s.role === "cozinha";
  const next =
    o.status === "Novo"
      ? "Aceito"
      : ["Aceito", "Em preparo"].includes(o.status)
        ? "Pronto"
        : o.status === "Pronto" && o.type === "Entrega"
          ? "Saiu para entrega"
          : o.paid || o.credit
            ? "Finalizado"
            : "";
  const move = (status, title, cls = "") =>
    btn(title, "act('status',{id:" + o.id + ",status:'" + status + "'})", cls);
  const receive = "pay(" + o.id + ")";
  const primary = next
    ? move(
        next,
        {
          Aceito: "Aceitar pedido",
          Pronto: "Pedido pronto",
          "Saiu para entrega": "Saiu para entrega",
          Finalizado: "Finalizar",
        }[next],
        "advance",
      )
    : cook
      ? "<small>Aguardando recebimento no caixa</small>"
      : finishBtns(o, "advance");
  const more =
    [
      "Aceito",
      "Em preparo",
      "Pronto",
      ...(o.type === "Entrega" ? ["Saiu para entrega"] : []),
      ...(o.paid ? ["Finalizado"] : []),
    ]
      .filter((t) => t !== next && t !== o.status)
      .map((t) => move(t, t))
      .join("") +
    (cook
      ? ""
      : btn("Histórico", "orderLog(" + o.id + ")") +
        (o.paid
          ? btn("Comprovante", "receipt(" + o.id + ",2)") +
            (s.role === "garcom"
              ? ""
              : btn("Cancelar", "cancelOrder(" + o.id + ")", "cancelTicket"))
          : (next
              ? finishBtns(
                  o,
                  "",
                  o.table || o.status === "Pronto" ? "Finalizar" : "Receber",
                )
              : "") +
            btn("Desconto ou dividir pagamento", receive) +
            (o.table
              ? btn("Transferir", "transfer(" + o.id + ")") +
                btn("Pré-conta", "receipt(" + o.id + ",1)")
              : "") +
            btn("Cancelar", "cancelOrder(" + o.id + ")", "cancelTicket")));
  return (
    '<div class="ticketActions">' +
    primary +
    btn("Comanda", "receipt(" + o.id + ",0)") +
    '<details id="actions-' +
    o.id +
    '"><summary>Mais ações</summary>' +
    more +
    "</details></div>"
  );
}
function card(o, mode) {
  let id = o.id;
  return (
    '<article class="st-' +
    norm(o.status).replace(/\W+/g, "-") +
    '"><b>#' +
    id +
    " · " +
    esc(o.table || o.type) +
    " · " +
    esc(o.status) +
    (o.bill ? " · CONTA PEDIDA" : "") +
    "</b><small>" +
    esc(
      [
        when(o.at),
        o.name !== o.table && o.name !== o.type && o.name,
        o.phone,
        o.address,
        o.when && "Agendado para " + when(o.when),
      ]
        .filter(Boolean)
        .join(" · "),
    ) +
    "</small>" +
    (o.note ? '<p class="onote">Obs.: ' + esc(o.note) + "</p>" : "") +
    items(o) +
    (s.role === "cozinha"
      ? ""
      : "<b>" +
        money(o.total) +
        (o.method ? " · " + esc(o.method) : "") +
        (changeDue(o)
          ? " · Troco para " +
            money(o.changeFor) +
            " · Devolver " +
            money(changeDue(o))
          : "") +
        (o.paid
          ? " · Pago" +
            (o.pay
              ? " (" +
                esc(
                  Object.keys(o.pay)
                    .filter((k) => o.pay[k])
                    .join(", "),
                ) +
                ")"
              : "")
          : o.credit
            ? " · Crediário (a receber)"
            : " · A receber") +
        "</b>") +
    (s.role === "cozinha" && o.paid && live(o)
      ? "<b>Pago · finalize ao entregar</b>"
      : "") +
    (mode === "board" ? boardActions(o) : orderActions(o)) +
    "</article>"
  );
}
function orderActions(o) {
  const id = o.id;
  return (
    btn("Comanda", "receipt(" + id + ",0)") +
    (s.role === "cozinha" ? "" : btn("Histórico", "orderLog(" + id + ")")) +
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
            ? btn("Comprovante", "receipt(" + id + ",2)") +
              (s.role === "garcom"
                ? ""
                : btn("Cancelar", "cancelOrder(" + id + ")"))
            : btn("Cancelar", "cancelOrder(" + id + ")") +
              (o.table
                ? btn("Transferir", "transfer(" + id + ")") +
                  btn("Pré-conta", "receipt(" + id + ",1)")
                : "") +
              finishBtns(o, "gold") +
              btn("Desconto ou dividir pagamento", "pay(" + id + ")"))
      : o.paid
        ? btn("Comprovante", "receipt(" + id + ",2)")
        : "")
  );
}
function receipt(id, k) {
  const o = order(id);
  if (!o) return notice("Pedido indisponível");
  const preparation = s.role === "cozinha" || k === 3;
  show(
    slipHTML(o, k, s) +
      printBtn +
      (o.table && k === 0 && !preparation
        ? btn("Só preparo", "receipt(" + id + ",3)")
        : ""),
  );
}
function slipHTML(o, k, state) {
  const id = o.id,
    h = state.shop;
  const company = state.company || state.receiptCompany || {};
  const preparation = state.role === "cozinha" || k === 3;
  const amount = (x) =>
    (x / 100).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const row = (a, b) =>
    '<div class="slipRow"><span>' +
    esc(a) +
    "</span><span>" +
    esc(b) +
    "</span></div>";
  const stamp = new Date(o.paid || o.at).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "medium",
  });
  const label = preparation
    ? "PREPARO"
    : ["Cancelado", "Transferido"].includes(o.status)
      ? o.status.toUpperCase()
      : k === 1
        ? "PRÉ-CONTA"
        : "VENDA";
  const contact = [
    company.tradeName || h.name,
    company.cnpj && "CNPJ: " + company.cnpj,
    h.address,
    h.phone,
  ]
    .filter(Boolean)
    .map(esc)
    .join("<br>");
  const lines = preparation
    ? items(o, true)
    : o.items
        .map(
          (i) =>
            '<div class="slipItem"><strong>' +
            esc(i.name) +
            "</strong>" +
            [i.extras.join(", "), i.note]
              .filter(Boolean)
              .map((x) => "<div>" + esc(x) + "</div>")
              .join("") +
            row(
              "",
              i.qty +
                " UN × " +
                amount(i.price) +
                "   " +
                amount(i.qty * i.price),
            ) +
            "</div>",
        )
        .join("");
  const payments = Object.entries(o.pay || {}).filter(([, v]) => v);
  const total = preparation
    ? ""
    : '<div class="slipTotals">' +
      (o.fee ? row("Entrega", amount(o.fee)) : "") +
      (o.discount ? row("Desconto", "−" + amount(o.discount)) : "") +
      (o.extra ? row("Acréscimo", amount(o.extra)) : "") +
      "<strong>" +
      row("TOTAL R$", amount(o.total)) +
      "</strong>" +
      (o.paid
        ? row("Forma de pagamento", "Valor pago") +
          payments.map(([m, v]) => row(m, amount(v))).join("")
        : row(
            live(o) ? "A RECEBER" : "Situação",
            live(o) ? o.method || "Em aberto" : o.status,
          )) +
      (changeDue(o)
        ? row("Troco para", amount(o.changeFor)) +
          row("Troco a devolver", amount(changeDue(o)))
        : "") +
      "</div>";
  return (
    '<div class="thermal">' +
    brand() +
    contact +
    "<br><strong>NÃO É DOCUMENTO FISCAL</strong>" +
    '<div class="slipTitle">' +
    label +
    " " +
    String(id).padStart(5, "0") +
    "</div>" +
    [
      o.table || o.type,
      o.name !== o.type && o.name !== o.table && o.name,
      o.phone,
      o.address,
      o.when && "Agendado para " + when(o.when),
      o.note && "Obs.: " + o.note,
    ]
      .filter(Boolean)
      .map(esc)
      .join("<br>") +
    '<div class="slipBody">' +
    (preparation ? "" : row("Descrição", "Qtd UN × Unit.   Total")) +
    lines +
    total +
    '</div><div class="slipEnd">NÃO É DOCUMENTO FISCAL<br>Data/Hora: ' +
    esc(stamp) +
    "<br>Obrigado, volte sempre!</div></div>"
  );
}
function transfer(id) {
  let o = order(id);
  show(
    "<h2>Transferir " +
      esc(o.table) +
      "</h2><label>Para a mesa" +
      sel(
        "dest",
        h.tables.filter((t) => t !== o.table),
      ) +
      "</label><label>O que transferir" +
      sel("part", [
        "Conta inteira",
        ...o.items.map((i) => i.qty + " × " + i.name),
      ]) +
      "</label>" +
      btn("Transferir", "doTransfer(" + id + ")", "gold"),
  );
}
function doTransfer(id) {
  let k = $("#part").selectedIndex - 1,
    i = order(id).items[k];
  act("transfer", {
    id,
    table: v("dest"),
    index: k < 0 ? null : k,
    name: i?.name,
  });
}
function payments(a) {
  return a.map((m, j) => field("p" + j, m, "0")).join("");
}
function values(a) {
  return Object.fromEntries(a.map((m, j) => [m, n("p" + j)]));
}
// Baixa direta, sem janela: registra o valor da conta na forma de pagamento
// escolhida pelo cliente e finaliza. Sem forma definida, o botão vira uma
// escolha rápida (Pix, Cartão, Dinheiro). Caixa fechado abre com fundo zero.
function finishBtns(o, cls = "", label = "Finalizar") {
  return h.methods.includes(o.method)
    ? btn(label + " · " + o.method, "finish(" + o.id + ")", cls)
    : '<div class="finishPick"><small>' +
        esc(label) +
        " com:</small>" +
        h.methods
          .map((m, j) => btn(m, "finish(" + o.id + "," + j + ")", cls))
          .join("") +
        "</div>";
}
const ownCash = () => s.cash.find((x) => x.who === s.who && !x.closed);
async function finish(id, j) {
  if (busy) return;
  const method = j == null ? order(id)?.method : h.methods[j];
  if (!order(id) || order(id).paid || !h.methods.includes(method)) return;
  if (!ownCash()) {
    await act("open", { value: 0 });
    if (!ownCash()) return;
  }
  const o = order(id);
  if (!o || o.paid) return;
  await act("pay", {
    id,
    pay: { [method]: o.total },
    discount: o.discount || 0,
    extra: o.extra || 0,
    changeFor: isCash(method) ? o.changeFor || 0 : 0,
  });
  if (!order(id) || order(id).paid)
    notice("#" + id + " finalizado · " + method + " " + money(o.total));
}
// Valor base da conta (itens + taxa de entrega), antes de desconto e acréscimo.
let payBase = 0;
function pay(id) {
  let o = order(id);
  payBase = o.total + o.discount - o.extra;
  show(
    "<h2>Finalizar #" +
      id +
      " · " +
      esc(o.table || o.type) +
      "</h2><p>Confirme o valor na maquininha ou no banco antes de registrar. Valores em reais.</p>" +
      '<div class="quick">' +
      h.methods
        .map((m, j) => btn("Tudo em " + m, "fillPay(" + j + ")"))
        .join("") +
      "</div>" +
      payments(h.methods) +
      "<details><summary>Desconto ou acréscimo</summary>" +
      field("discount", "Desconto (R$)", "0") +
      field("extra", "Acréscimo (R$)", "0") +
      "</details>" +
      changeFields(
        "bill",
        o.changeFor ? "yes" : isCash(o.method) ? "no" : "",
        o.changeFor ? reais(o.changeFor) : "",
      ) +
      '<p id="paysum" role="status"></p>' +
      btn(
        "Finalizar",
        "act('pay',{id:" +
          id +
          ",changeFor:v('billNeed')==='yes'?n('billTender'):0,discount:n('discount'),extra:n('extra'),pay:values(h.methods)})",
        "gold",
      ),
  );
  d.oninput = paySum;
  const j = h.methods.indexOf(o.method);
  if (j >= 0) fillPay(j);
  else paySum();
}
const due = () => payBase + (n("extra") || 0) - (n("discount") || 0);
function fillPay(j) {
  h.methods.forEach(
    (_, k) => ($("#p" + k).value = k === j ? reais(due()) : "0"),
  );
  paySum();
}
function paySum() {
  if (!$("#paysum")) return;
  let got = Object.values(values(h.methods)).reduce((a, x) => a + (x || 0), 0),
    rest = due() - got;
  const change = changeInfo("bill", cashPart(values(h.methods)));
  d.querySelector("button.gold").disabled = !change.valid || rest !== 0;
  $("#paysum").innerHTML =
    "<b>Total " +
    money(due()) +
    "</b>" +
    (rest > 0
      ? "Falta " + money(rest)
      : rest < 0
        ? "Passou " +
          money(-rest) +
          ". Registre só o valor da conta (o troco não entra no caixa)."
        : "Valores conferidos ✓");
}
function move(withdraw) {
  act("move", { withdraw, value: n("amount"), reason: v("reason") });
}
let methods;
// Fechamento: Pix e Cartão já vêm com o valor do sistema (confira com o
// relatório da maquininha); o dinheiro da gaveta é contado na hora.
function closeCash() {
  const c = ownCash();
  if (!c) return;
  methods = [...new Set([...h.methods, ...Object.keys(c.expected)])];
  show(
    "<h2>Fechar caixa</h2><p>Pix e Cartão já vêm preenchidos com o valor do sistema: ajuste só se a maquininha mostrar outro valor. Conte o dinheiro da gaveta e informe o total.</p>" +
      '<table class="t2 closeTable"><tr><th>Forma</th><th>Sistema</th><th>Conferido</th><th>Diferença</th></tr>' +
      methods
        .map(
          (m, j) =>
            "<tr><td>" +
            esc(m) +
            '</td><td class="n">' +
            money(c.expected[m] || 0) +
            '</td><td><input id="p' +
            j +
            '" inputmode="decimal" placeholder="0,00" value="' +
            (isCash(m) ? "" : reais(c.expected[m] || 0)) +
            '"></td><td class="n" id="d' +
            j +
            '">—</td></tr>',
        )
        .join("") +
      "</table>" +
      btn("Fechar caixa", "act('close',{count:values(methods)})", "gold"),
  );
  d.oninput = () => {
    let missing = false;
    methods.forEach((m, j) => {
      const typed = $("#p" + j).value.trim();
      if (!typed) missing = true;
      const diff = n("p" + j) - (c.expected[m] || 0);
      $("#d" + j).textContent = !typed
        ? "—"
        : diff
          ? (diff > 0 ? "sobra " : "falta ") + money(Math.abs(diff))
          : "ok";
    });
    d.querySelector("button.gold").disabled = missing;
  };
  d.oninput();
}
function cashMove(withdraw) {
  show(
    "<h2>" +
      (withdraw ? "Retirada de dinheiro" : "Entrada de dinheiro") +
      "</h2><p>" +
      (withdraw
        ? "Dinheiro que sai da gaveta (sangria), como depósito ou pagamento de fornecedor."
        : "Dinheiro colocado na gaveta (suprimento), como reforço de troco.") +
      "</p>" +
      field("amount", "Valor (R$)") +
      field("reason", "Motivo") +
      btn("Confirmar", "move(" + withdraw + ")", "gold"),
  );
}
const hm = (t) =>
  new Date(t).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
function cashPage() {
  const c = ownCash(),
    manager = ["admin", "gerente"].includes(s.role),
    got = Object.fromEntries(h.methods.map((m) => [m, 0]));
  let total = 0,
    sales = 0,
    cashIn = 0,
    cashOut = 0;
  for (const m of c?.moves || [])
    if (m.pay) {
      if (!m.refund) sales++;
      for (const [k, x] of Object.entries(m.pay))
        if (x) {
          got[k] = (got[k] || 0) + x;
          total += x;
        }
    } else if (m.withdraw) cashOut += m.value;
    else cashIn += m.value;
  const drawer = c?.expected.Dinheiro || 0,
    cashSales = Object.entries(got)
      .filter(([k]) => isCash(k))
      .reduce((a, [, x]) => a + x, 0),
    float = drawer - cashSales - cashIn + cashOut,
    tile = (t, x, sub = "") =>
      "<div><small>" +
      esc(t) +
      "</small><b>" +
      money(x) +
      "</b>" +
      (sub ? "<small>" + esc(sub) + "</small>" : "") +
      "</div>",
    row = (o) =>
      '<div class="cashRow"><span><b>#' +
      o.id +
      " · " +
      esc(o.table || o.type) +
      "</b><small>" +
      esc([o.name, o.status, hm(o.at)].filter(Boolean).join(" · ")) +
      "</small></span><b>" +
      money(o.total) +
      "</b>" +
      finishBtns(
        o,
        "gold",
        o.table || ["Pronto", "Saiu para entrega"].includes(o.status)
          ? "Finalizar"
          : "Receber",
      ) +
      "</div>",
    moveLine = (m) => {
      if (m.pay) {
        const o = s.orders.find((x) => x.id === m.id),
          value = Object.values(m.pay).reduce((a, x) => a + (x || 0), 0);
        return (
          "<tr><td>" +
          hm(m.at) +
          "</td><td>" +
          (m.refund ? "Estorno #" : "Venda #") +
          m.id +
          (o ? " · " + esc(o.table || o.type) : "") +
          "<small>" +
          esc(
            Object.entries(m.pay)
              .filter(([, x]) => x)
              .map(([k]) => k)
              .join(" + "),
          ) +
          '</small></td><td class="n ' +
          (value < 0 ? 'out">− ' : 'in">+ ') +
          money(Math.abs(value)) +
          "</td></tr>"
        );
      }
      return (
        "<tr><td>" +
        hm(m.at) +
        "</td><td>" +
        (m.withdraw ? "Retirada" : "Entrada") +
        " de dinheiro<small>" +
        esc(m.reason) +
        '</small></td><td class="n ' +
        (m.withdraw ? "out" : "in") +
        '">' +
        (m.withdraw ? "− " : "+ ") +
        money(m.value) +
        "</td></tr>"
      );
    };
  const main = c
    ? '<div class="cashPanel cashMain"><div class="cashHead"><div><small>Meu caixa</small><h3>Aberto às ' +
      hm(c.at) +
      (day(c.at) !== day(Date.now()) ? " de " + day(c.at) : "") +
      '</h3></div><span class="cashPill on">Aberto</span></div>' +
      '<div class="cashTotal"><small>Recebido neste caixa</small><b>' +
      money(total) +
      "</b><small>" +
      sales +
      (sales === 1 ? " venda" : " vendas") +
      "</small></div>" +
      '<div class="stats">' +
      Object.entries(got)
        .map(([k, x]) => tile(k, x))
        .join("") +
      tile(
        "Dinheiro na gaveta",
        drawer,
        "troco inicial " +
          money(float) +
          (cashIn ? " + entradas " + money(cashIn) : "") +
          (cashOut ? " − retiradas " + money(cashOut) : ""),
      ) +
      "</div>" +
      '<div class="cashActions">' +
      btn("+ Entrada de dinheiro", "cashMove(false)") +
      btn("− Retirada de dinheiro", "cashMove(true)") +
      btn("Fechar caixa", "closeCash()", "gold") +
      "</div></div>"
    : '<div class="cashPanel cashMain"><div class="cashHead"><div><small>Meu caixa</small><h3>Caixa fechado</h3></div><span class="cashPill">Fechado</span></div>' +
      "<p>Os pagamentos entram aqui sozinhos: o caixa abre automaticamente, sem troco inicial, no primeiro pedido. Se for começar com dinheiro de troco na gaveta, informe o valor e abra agora.</p>" +
      field("amount", "Troco inicial na gaveta (R$)", "0,00") +
      btn("Abrir caixa", "act('open',{value:n('amount')})", "gold") +
      "</div>";
  const moves = c
    ? '<div class="cashPanel"><h3>Movimentos do caixa</h3>' +
      (c.moves.length
        ? '<table class="t2 cashMoves">' +
          c.moves.slice().reverse().map(moveLine).join("") +
          "</table>"
        : "<p>Nenhum movimento ainda.</p>") +
      "</div>"
    : "";
  const today = day(Date.now()),
    others = s.cash
      .map((x, j) => [x, j])
      .filter(([x]) => x !== c && (!x.closed || day(x.closed) === today));
  const history = others.length
    ? '<div class="cashPanel"><h3>' +
      (manager ? "Caixas de hoje" : "Meus caixas de hoje") +
      "</h3>" +
      others
        .map(
          ([x, j]) =>
            '<div class="cashRow"><span><b>' +
            esc(x.who) +
            "</b><small>" +
            hm(x.at) +
            (x.closed ? " às " + hm(x.closed) : " · em aberto") +
            "</small></span>" +
            (x.diff
              ? (() => {
                  const t = Object.values(x.diff).reduce((a, y) => a + y, 0);
                  return (
                    '<b class="' +
                    (t ? "out" : "in") +
                    '">' +
                    (t
                      ? (t > 0 ? "sobra " : "falta ") + money(Math.abs(t))
                      : "conferido") +
                    "</b>"
                  );
                })()
              : "<b></b>") +
            btn("Detalhes", "cashView(" + j + ")") +
            "</div>",
        )
        .join("") +
      "</div>"
    : "";
  return (
    '<div class="cashBox"><div class="cashCol">' +
    main +
    '</div><div class="cashCol">' +
    moves +
    history +
    "</div></div>"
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
let editing,
  showArchived = false;
function editProduct(id, copy = false) {
  const source = prod(id);
  const p = (editing = copy
    ? {
        ...source,
        id: undefined,
        name: source.name + " (cópia)",
        stock: null,
        featured: false,
      }
    : source || {
        active: true,
        web: true,
        pos: true,
        groups: [],
        low: 0,
        block: true,
        rank: 99,
        cat: cat || "",
      });
  const check = (k, label) =>
    '<label><input id="' +
    k +
    '" type="checkbox" ' +
    (p[k] ? "checked" : "") +
    ">" +
    label +
    "</label>";
  show(
    "<h2>" +
      (p.id ? "Editar produto" : copy ? "Duplicar produto" : "Novo produto") +
      "</h2>" +
      '<div class="productForm">' +
      field("pn", "Nome do produto", p.name) +
      '<div class="pair"><label>Categoria<input id="pc" list="categories" placeholder="Escolha ou digite uma nova" value="' +
      esc(p.cat) +
      '"><datalist id="categories">' +
      [...new Set(s.products.map((x) => x.cat))]
        .map((x) => '<option value="' + esc(x) + '"></option>')
        .join("") +
      "</datalist></label>" +
      field("pp", "Preço (R$)", p.price == null ? "" : reais(p.price)) +
      "</div>" +
      field("pd", "Descrição", p.desc) +
      '<div class="visibility">' +
      check("active", "Disponível") +
      check("pos", "PDV") +
      check("web", "Cardápio") +
      "</div>" +
      '<details><summary>Foto e destaque</summary><img id="previewPhoto" alt="Foto do produto" hidden><label>Escolher foto<input type="file" accept="image/*" onchange="photo(this)"></label>' +
      field("ph", "Link da foto", p.photo) +
      btn(
        "Remover foto",
        "document.querySelector('#ph').value='';previewPhoto()",
      ) +
      check("featured", "Destacar na vitrine") +
      field("rank", "Ordem na lista", p.rank, "number") +
      "</details>" +
      "<details><summary>Estoque" +
      (p.stock != null ? " · " + p.stock : "") +
      "</summary>" +
      field(
        "balance",
        "Quantidade atual (vazio para estoque livre)",
        p.stock ?? "",
        "number",
      ) +
      field("low", "Avisar quando restarem", p.low, "number") +
      check("block", "Bloquear venda sem saldo") +
      (p.id ? field("why", "Motivo do ajuste de quantidade") : "") +
      "</details>" +
      "<details><summary>Complementos (" +
      p.groups.length +
      ')</summary><div id="optionsEditor"></div>' +
      btn("+ Grupo de complementos", "addGroup()") +
      "</details>" +
      (p.id
        ? '<div class="moreProduct">' +
          btn("Duplicar", "editProduct(" + id + ",true)") +
          (s.role === "admin"
            ? btn("Arquivar", "archiveProduct(" + id + ")")
            : "") +
          "</div>"
        : "") +
      "</div>" +
      '<div class="saveLine">' +
      btn("Salvar produto", "saveProduct()", "gold") +
      "</div>",
  );
  $("#pp").inputMode = "decimal";
  $("#ph").onchange = previewPhoto;
  previewPhoto();
  p.groups.forEach((g) => addGroup(g));
}
function previewPhoto() {
  const img = $("#previewPhoto");
  if (!img) return;
  img.hidden = !v("ph");
  if (img.hidden) img.removeAttribute("src");
  else img.src = v("ph");
}
function addGroup(
  g = { name: "", min: 0, max: 1, options: [{ name: "", price: 0 }] },
) {
  const el = block(
    "optionGroup",
    '<label>Grupo<input class="gn" placeholder="Ex.: Cobertura" value="' +
      esc(g.name) +
      '"></label><div class="pair"><label>Mínimo<input type="number" min="0" class="gmin" value="' +
      Number(g.min) +
      '"></label><label>Máximo<input type="number" min="1" class="gmax" value="' +
      Number(g.max) +
      '"></label></div><div class="optionList"></div>' +
      btn("+ Opção", "addOption(this.parentElement)") +
      btn("Remover grupo", "this.parentElement.remove()"),
  );
  $("#optionsEditor").append(el);
  g.options.forEach((o) => addOption(el, o));
}
function addOption(el, o = { name: "", price: 0 }) {
  el.querySelector(".optionList").append(
    block(
      "optionRow",
      '<label>Opção<input class="oname" value="' +
        esc(o.name) +
        '"></label><label>Extra (R$)<input class="oprice" inputmode="decimal" value="' +
        reais(o.price) +
        '"></label><label><input class="onoff" type="checkbox" ' +
        (o.active !== false ? "checked" : "") +
        ">Ativa</label>" +
        btn("Excluir", "this.parentElement.remove()"),
    ),
  );
}
function centsField(value) {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim()))
    throw Error("Confira o preço em reais. Exemplo: 12,50");
  return Math.round(Number(value.replace(",", ".")) * 100);
}
function readGroups() {
  return Array.from(d.querySelectorAll(".optionGroup"), (el) => {
    const name = el.querySelector(".gn").value.trim(),
      min = +el.querySelector(".gmin").value,
      max = +el.querySelector(".gmax").value;
    const options = Array.from(el.querySelectorAll(".optionRow"), (row) => ({
      name: row.querySelector(".oname").value.trim(),
      price: centsField(row.querySelector(".oprice").value),
      active: row.querySelector(".onoff").checked,
    }));
    if (
      !name ||
      !options.length ||
      options.some((o) => !o.name) ||
      !Number.isInteger(min) ||
      !Number.isInteger(max) ||
      min < 0 ||
      min > max ||
      max < 1 ||
      min > options.filter((o) => o.active).length
    )
      throw Error(
        "Confira os nomes, opções ativas e limites dos complementos.",
      );
    return { name, min, max, options };
  });
}
function archiveProduct(id) {
  const p = prod(id);
  if (!p || s.role !== "admin") return;
  if (
    !confirm(
      (p.archived
        ? "Restaurar com a disponibilidade anterior"
        : "Arquivar sem apagar o histórico") +
        " — " +
        p.name +
        "?",
    )
  )
    return;
  act("product", {
    before: p,
    product: p.archived
      ? {
          ...p,
          ...(p.priorVisibility || { active: true, pos: true, web: true }),
          priorVisibility: undefined,
          archived: false,
        }
      : {
          ...p,
          archived: true,
          priorVisibility: { active: p.active, pos: p.pos, web: p.web },
        },
  });
}
function saveProduct() {
  try {
    if (!v("pn") || !v("pc")) throw Error("Preencha o nome e a categoria.");
    const balance = v("balance") === "" ? null : +v("balance");
    if (balance !== null && (!Number.isSafeInteger(balance) || balance < 0))
      throw Error("Confira a quantidade em estoque.");
    let adjust = {};
    if (balance !== (editing.stock ?? null)) {
      if (editing.id && !v("why"))
        throw Error("Informe o motivo do ajuste de estoque.");
      adjust = { balance, reason: editing.id ? v("why") : "Cadastro inicial" };
    }
    act("product", {
      ...adjust,
      before: editing.id ? editing : undefined,
      product: {
        ...editing,
        name: v("pn"),
        cat: v("pc"),
        desc: v("pd"),
        price: centsField(v("pp")),
        photo: v("ph"),
        rank: +v("rank"),
        low: +v("low"),
        groups: readGroups(),
        ...Object.fromEntries(
          ["featured", "active", "web", "pos", "block"].map((k) => [
            k,
            $("#" + k).checked,
          ]),
        ),
      },
    });
  } catch (e) {
    alert(e.message);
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
const roles = {
  garcom: "Garçom",
  cozinha: "Cozinha",
  caixa: "Caixa",
  gerente: "Gerente",
  admin: "Administrador",
};
function team() {
  show(
    "<h2>Equipe</h2>" +
      (s.staff
        .map(
          (x) =>
            '<button class="row" onclick="staffEdit(' +
            esc(JSON.stringify(x.name)) +
            ')"><b>' +
            esc(x.name) +
            "</b><small>" +
            esc(roles[x.role] || x.role) +
            " · " +
            (x.enabled ? "Ativo" : "Desativado") +
            "</small></button>",
        )
        .join("") || "<p>Nenhum operador cadastrado.</p>") +
      "<h3>Novo acesso ou alteração</h3><p>Toque em um nome para alterar. Senha vazia mantém a atual.</p>" +
      field("staffName", "Usuário") +
      field("staffPw", "Senha de 12 caracteres ou mais", "", "password") +
      "<label>Perfil" +
      pick("staffRole", Object.entries(roles)) +
      "</label><label>Situação" +
      sel("enabled", ["Ativo", "Desativado"]) +
      "</label>" +
      btn(
        "Salvar acesso",
        "act('staff',{name:v('staffName'),password:v('staffPw'),role:v('staffRole'),enabled:v('enabled')==='Ativo'})",
        "gold",
      ),
  );
}
function staffEdit(name) {
  let x = s.staff.find((y) => y.name === name);
  $("#staffName").value = x.name;
  $("#staffRole").value = x.role;
  $("#enabled").value = x.enabled ? "Ativo" : "Desativado";
  $("#staffPw").focus();
}
async function photo(input) {
  if (!input.files.length) return;
  const saveBtn = d.querySelector(".saveLine button");
  saveBtn.disabled = true;
  saveBtn.textContent = "Enviando foto…";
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
    if (!input.isConnected) return;
    $("#ph").value = r.url;
    previewPhoto();
  } catch (e) {
    alert(e.message);
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar produto";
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
  posDraft = { ...posDraft, table: "mesa:" + t, settle: "" };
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
    ready = o.items.some((i) => i.st === "Pronto");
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
            (staff || (i.st === "Novo" && ["Novo", "Aceito"].includes(o.status))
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
      finishBtns(o, "gold", "Finalizar mesa") +
      btn("Desconto ou dividir pagamento", "pay(" + id + ")"),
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
      ((k === "autoAccept" ? h[k] !== false : h[k]) ? "checked" : "") +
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
      "Aceitar pedidos do site automaticamente (vão direto para a produção)",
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
    btn("Salvar configurações", "saveSettings()", "gold")
  );
}
function addZone(name = "", fee = "") {
  const row = block(
    "zoneRow",
    '<input aria-label="Bairro" placeholder="Bairro" value="' +
      esc(name) +
      '"><input aria-label="Taxa em reais" placeholder="R$" inputmode="decimal" value="' +
      esc(fee) +
      '">' +
      btn("Excluir", "dirty=true;this.parentElement.remove()"),
  );
  $(".zoneRows").append(row);
  if (!name) row.firstElementChild.focus();
}
function saveSettings() {
  try {
    if ($(".zoneRows")) {
      const names = new Set();
      $("#zones").value = [...document.querySelectorAll(".zoneRow")]
        .map((row) => {
          const [a, b] = row.querySelectorAll("input"),
            name = a.value.trim();
          if (!name || name.includes("=") || names.has(norm(name)))
            throw Error("Confira os bairros vazios ou repetidos.");
          names.add(norm(name));
          return name + " = " + reais(centsField(b.value));
        })
        .join("\n");
    }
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
    if (shop.delivery && !Object.keys(zones).length)
      throw Error("Inclua ao menos um bairro para habilitar entregas.");
    if ($("#storeName")) shop.name = v("storeName");
    const extraData = $("#legalName")
      ? {
          company: Object.fromEntries(
            ["legalName", "tradeName", "cnpj", "contact", "cep"].map((k) => [
              k,
              v(k),
            ]),
          ),
          previousCompany: s.company,
        }
      : {};
    act("shop", { shop, before: h, ...extraData });
  } catch (e) {
    alert(e.message);
  }
}

// ---------- Utilitários do painel ----------
function unlockAudio() {
  try {
    audio ??= new AudioContext();
    audio.resume();
    loadOrderSound();
  } catch {}
}
// Som de pedido novo (arquivo da loja). Carrega uma vez, depois que o
// navegador libera o áudio; não sobrepõe se ainda estiver tocando.
let orderSound,
  orderSoundLoading,
  orderSoundUntil = 0;
function loadOrderSound() {
  if (orderSound || orderSoundLoading || !audio) return;
  orderSoundLoading = fetch("/novo-pedido.mp3")
    .then((r) => r.arrayBuffer())
    .then((b) => audio.decodeAudioData(b))
    .then((buffer) => (orderSound = buffer))
    .catch(() => {})
    .finally(() => (orderSoundLoading = null));
}
// Volume dos alertas (0% a 200%), guardado neste aparelho.
let volume = Math.min(2, Math.max(0, Number(localStorage.alertVolume ?? 1))),
  gainNode;
function soundOut() {
  if (!gainNode) {
    gainNode = audio.createGain();
    gainNode.connect(audio.destination);
  }
  gainNode.gain.value = volume;
  return gainNode;
}
function setVolume(x) {
  volume = Math.min(2, Math.max(0, Number(x) / 100));
  localStorage.alertVolume = volume;
  if (gainNode) gainNode.gain.value = volume;
  if ($("#volLabel"))
    $("#volLabel").textContent = Math.round(volume * 100) + "%";
  if ($("#vol")) $("#vol").value = Math.round(volume * 100);
}
function soundBar() {
  return (
    '<div class="soundBar"><span>🔔 Som de pedido novo</span>' +
    btn("▶ Testar som", "testOrderSound()") +
    btn("−", "setVolume(volume*100-10)", "", false) +
    '<input type="range" id="vol" aria-label="Volume" min="0" max="200" step="10" value="' +
    Math.round(volume * 100) +
    '" oninput="setVolume(this.value)" onchange="this.blur()">' +
    btn("+", "setVolume(volume*100+10)") +
    '<b id="volLabel">' +
    Math.round(volume * 100) +
    "%</b></div>"
  );
}
// Ativar som: libera o áudio e toca o som de pedido novo uma vez.
function testOrderSound() {
  unlockAudio();
  Promise.resolve(orderSoundLoading).then(() => {
    orderSoundUntil = 0;
    playOrderSound();
    draw();
  });
}
function playOrderSound() {
  if (!audio) return;
  if (!orderSound) {
    loadOrderSound();
    const o = audio.createOscillator();
    o.connect(soundOut());
    o.start();
    o.stop(audio.currentTime + 0.38);
    return;
  }
  if (audio.currentTime < orderSoundUntil) return;
  const src = audio.createBufferSource();
  src.buffer = orderSound;
  src.connect(soundOut());
  src.start();
  orderSoundUntil = audio.currentTime + orderSound.duration;
}
// Qualquer toque no painel libera o som dos alertas (exigência dos navegadores).
if (admin) {
  document.addEventListener("pointerdown", unlockAudio, true);
  main.addEventListener("input", (e) => {
    // Busca e filtros não contam: só formulários de cadastro e caixa.
    if (e.target.closest(".posFields,.posEditor")) return;
    if (!e.target.matches("#search,#filter,#channel,#start,#end,#vol"))
      dirty = true;
  });
}
const when = (t) =>
    t
      ? new Date(t).toLocaleString("pt-BR", {
          timeZone: "America/Sao_Paulo",
          dateStyle: "short",
          timeStyle: "short",
        })
      : "",
  // Lista de seleção com valor e rótulo distintos.
  pick = (k, pairs, chosen = "") =>
    '<select id="' +
    k +
    '">' +
    pairs
      .map(
        ([x, t]) =>
          '<option value="' +
          esc(x) +
          '"' +
          (x === chosen ? " selected" : "") +
          ">" +
          esc(t) +
          "</option>",
      )
      .join("") +
    "</select>",
  kv = (o, f = money) =>
    '<table class="t2">' +
    Object.entries(o)
      .map(
        ([k, x]) =>
          "<tr><td>" + esc(k) + '</td><td class="n">' + f(x) + "</td></tr>",
      )
      .join("") +
    "</table>",
  opNames = {
    order: "Lançamento",
    status: "Situação",
    pay: "Recebimento",
    transfer: "Transferência",
    void: "Item cancelado",
    served: "Servido",
    bill: "Conta pedida",
    shop: "Configurações",
    product: "Produto",
    stock: "Estoque",
    avail: "Disponibilidade",
    client: "Cliente",
    open: "Abertura de caixa",
    move: "Movimento de caixa",
    close: "Fechamento de caixa",
    staff: "Equipe",
    import: "Importação",
  };
function cancelOrder(id) {
  let r = prompt(
    "Motivo do cancelamento do pedido #" +
      id +
      (order(id)?.paid ? " (o valor sai do caixa)" : ""),
  );
  if (r?.trim()) act("status", { id, status: "Cancelado", reason: r.trim() });
}
function orderLog(id) {
  let o = order(id);
  show(
    "<h2>Pedido #" +
      id +
      "</h2>" +
      o.items.map(line).join("") +
      "<b>Total " +
      money(o.total) +
      "</b><h3>Histórico</h3>" +
      events(o.history || []),
  );
}
function events(a) {
  return (
    '<table class="t2">' +
    a
      .map(
        (e) =>
          "<tr><td>" +
          when(e.at) +
          "</td><td>" +
          esc(e.who) +
          "</td><td>" +
          esc(
            [
              opNames[e.op] || e.op,
              e.id && "#" + e.id,
              e.status,
              e.table,
              e.name,
              e.role && roles[e.role],
              e.reason,
            ]
              .filter(Boolean)
              .join(" · "),
          ) +
          "</td></tr>",
      )
      .join("") +
    "</table>"
  );
}
function audit(log) {
  return log.length
    ? "<p>" +
        log.length +
        " registro(s), mais recentes primeiro.</p>" +
        events(log.slice().reverse())
    : "<p>Nenhum registro no período.</p>";
}
function cashView(j) {
  let c = s.cash[j];
  show(
    brand() +
      "<h2>Caixa de " +
      esc(c.who) +
      "</h2><p>Aberto " +
      when(c.at) +
      (c.closed ? " · fechado " + when(c.closed) : " · em aberto") +
      "</p><h3>Esperado</h3>" +
      kv(c.expected) +
      (c.count
        ? "<h3>Contado</h3>" + kv(c.count) + "<h3>Diferença</h3>" + kv(c.diff)
        : "") +
      "<h3>Movimentos</h3>" +
      ('<table class="t2">' +
        c.moves
          .map(
            (m) =>
              "<tr><td>" +
              when(m.at) +
              "</td><td>" +
              (m.pay
                ? (m.refund ? "Estorno #" : "Recebimento #") +
                  m.id +
                  " · " +
                  esc(
                    Object.entries(m.pay)
                      .filter(([, x]) => x)
                      .map(([k, x]) => k + " " + money(x))
                      .join(", "),
                  )
                : (m.withdraw ? "Sangria " : "Suprimento ") +
                  money(m.value) +
                  " · " +
                  esc(m.reason)) +
              "</td></tr>",
          )
          .join("") +
        "</table>" || "<p>Sem movimentos.</p>") +
      printBtn,
  );
}
function reportView(r) {
  let stat = (t, x) => "<div><small>" + t + "</small><b>" + x + "</b></div>",
    table = (a, f) =>
      a.length
        ? '<table class="t2">' +
          a
            .map(
              ([k, x]) =>
                "<tr><td>" +
                esc(k) +
                '</td><td class="n">' +
                f(x) +
                "</td></tr>",
            )
            .join("") +
          "</table>"
        : "<p>Sem dados no período.</p>";
  return (
    '<div class="stats">' +
    stat("Vendas", r.vendas) +
    stat("Pedidos pagos", r.pedidosPagos) +
    stat("Ticket médio", r.ticket) +
    stat("Descontos", r.descontos) +
    stat("Acréscimos", r.acrescimos) +
    stat("Taxas de entrega", r.taxasEntrega) +
    stat("Cancelados", r.cancelados + " · " + r.valorCancelado) +
    stat("Suprimentos", r.suprimentos) +
    stat("Sangrias", r.sangrias) +
    stat("Em aberto sem recebimento", r.emAbertoSemRecebimento) +
    "</div><h3>Por forma de pagamento</h3>" +
    table(r.metodosCentavos, money) +
    "<h3>Por atendimento</h3>" +
    table(r.canaisCentavos, money) +
    "<h3>Produtos vendidos (unidades)</h3>" +
    table(r.produtos, (x) => x) +
    "<h3>Caixas</h3>" +
    (r.caixas
      .map(
        (c) =>
          "<p>" +
          esc(c.who) +
          " · aberto " +
          when(c.at) +
          (c.closed
            ? " · fechado " +
              when(c.closed) +
              " · diferença " +
              money(Object.values(c.diff || {}).reduce((a, x) => a + x, 0))
            : " · em aberto") +
          "</p>",
      )
      .join("") || "<p>Nenhum caixa no período.</p>")
  );
}

// Composição do painel. Os controles originais mantêm os mesmos eventos.
const officePaths = {
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  Pedidos:
    "M6 4h12a2 2 0 0 1 2 2v15l-4-2-4 2-4-2-4 2V6a2 2 0 0 1 2-2ZM8 9h8M8 13h6",
  PDV: "M3 3h2l3 13h11l3-10H6M10 20h.01M18 20h.01M14 8v5M11.5 10.5h5",
  Mesas: "M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z",
  Caixa: "M3 7h18v14H3zM3 7V5l14-3v5M21 12h-7v5h7M17 14.5h.1",
  Crediário: "M4 4h12l4 4v12H4zM8 9h6M8 13h8M8 17h5M16 4v4h4",
  Clientes:
    "M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M18 5q5 3 0 6M20 14l2 3",
  Produtos: "M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10M7 5l9 5",
  Configurações:
    "M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11M9 4h4v4H9zM15 10h4v4h-4zM6 16h4v4H6z",
  Relatórios: "M3 3v18h18M8 16v-5m5 5V5m5 11V8",
  Auditoria: "M3 10a9 9 0 1 1 1 7M3 4v6h6M12 7v6l4 2",
  Sair: "M10 3H4v18h6M9 12h12m-5-5 5 5-5 5",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
  check: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6",
  bell: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 21h4",
  open: "M14 4h6v6M20 4 10 14M10 5H4v15h15v-6",
};
const lineIcon = (name) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  officePaths[name] +
  '"/></svg>';
function block(cls, html = "") {
  const el = document.createElement("div");
  el.className = cls;
  el.innerHTML = html;
  return el;
}
function arrangeLogin() {
  main.className = "signin";
  const login = block("loginBox");
  login.append(...main.childNodes);
  const first = login.querySelector("button");
  login.append(first);
  login.querySelector("h1").outerHTML =
    '<span class="kicker">DOCE LU BISTRÔ</span><h1>Acesso da equipe</h1><p>Entre para gerenciar a loja.</p>';
  main.append(block("loginPhoto", brand()), login);
  $("#user").autocomplete = "username";
  $("#pass").autocomplete = "current-password";
  login.onkeydown = (e) => {
    if (e.key === "Enter" && e.target.matches("input")) {
      e.preventDefault();
      signIn();
    }
  };
}
function arrangeOffice(tabs) {
  main.className = "office";
  main.dataset.page = page;
  const title = main.firstElementChild;
  const links = [...main.children].slice(1, 1 + tabs.length);
  const exit = links.at(-1).nextElementSibling;
  const sound =
    exit.nextElementSibling?.matches("button.gold") &&
    exit.nextElementSibling.textContent.includes("alertas")
      ? exit.nextElementSibling
      : null;
  title.remove();
  const side = block("rail", '<div class="identity">' + brand() + "</div>");
  const area = block("destinations");
  for (const group of [
    ["Atendimento", "Pedidos", "PDV", "Mesas", "Caixa", "Crediário"],
    [
      "Gestão",
      "Clientes",
      "Produtos",
      "Relatórios",
      "Auditoria",
      "Configurações",
    ],
  ]) {
    const allowed = group.slice(1).filter((t) => tabs.includes(t));
    if (!allowed.length) continue;
    area.insertAdjacentHTML(
      "beforeend",
      '<small class="kicker">' + group[0] + "</small>",
    );
    for (const t of allowed) {
      const link = links[tabs.indexOf(t)];
      link.insertAdjacentHTML("afterbegin", lineIcon(t));
      if (t === page) link.setAttribute("aria-current", "page");
      area.append(link);
    }
  }
  exit.insertAdjacentHTML("afterbegin", lineIcon("Sair"));
  side.append(
    area,
    block(
      "staffCard",
      "<span>" +
        esc(s.who.slice(0, 1).toUpperCase()) +
        "</span><div>" +
        esc(s.who) +
        "<small>" +
        esc(roles[s.role]) +
        "</small></div>",
    ),
    exit,
  );
  const head = block(
    "workspaceTop",
    brand() +
      "<h1>" +
      esc(page) +
      '</h1><span class="shopState ' +
      (h.open ? "open" : "") +
      '">' +
      (h.open ? "Loja aberta" : "Loja fechada") +
      '</span><div class="toolsRight"><a href="/" target="_blank" rel="noopener">Ver cardápio ' +
      lineIcon("open") +
      "</a></div>",
  );
  if (s.printer && ["Pedidos", "Configurações"].includes(page)) {
    head.lastElementChild.insertAdjacentHTML(
      "afterbegin",
      '<a class="printerDownload" download="DoceLu-Impressao.zip" href="/DoceLu-Impressao.zip" title="Baixar DoceLu-Impressao.zip para Windows">' +
        lineIcon("download") +
        "Baixar atalho de impressão</a>",
    );
  }
  if (s.printer && (page === "Pedidos" || printerMode)) {
    head.lastElementChild.insertAdjacentHTML(
      "afterbegin",
      '<button id="printerBtn" onclick="printerMenu()">' +
        printerLabel() +
        "</button>",
    );
    queueMicrotask(paintPrinter);
  }
  if (sound) {
    sound.innerHTML = lineIcon("bell") + " Ativar som";
    sound.title = "Ativar som dos alertas";
    head.lastElementChild.prepend(sound);
  }
  if (page === "Pedidos" && tabs.includes("PDV"))
    head.lastElementChild.insertAdjacentHTML(
      "beforeend",
      btn("+ Novo pedido", "go('PDV')", "gold"),
    );
  const body = block("desk");
  body.append(...main.childNodes);
  main.append(side, head, body);
  body.querySelector(":scope > h2")?.remove();
  const group = (cls, nodes) => {
    const a = nodes.filter(Boolean);
    if (!a.length) return;
    const box = block(cls);
    a[0].before(box);
    box.append(...a);
    return box;
  };
  if ($("#start")) {
    const filters = [...body.children];
    const stop = filters.findIndex((el) => el.textContent === "Filtrar");
    if (stop >= 0) group("filters", filters.slice(0, stop + 1));
  }
  if (page === "PDV" || page === "Produtos") {
    const search = $("#search").parentElement;
    $("#search").placeholder = "Digite o nome do produto";
    if (page === "Produtos") {
      const upload = body.querySelector("input[type=file]");
      upload.parentElement.classList.add("importCsv");
      upload.tabIndex = 0;
    }
    const cats = body.querySelector("aside");
    const tools = group("findBar", [
      search,
      ...(page === "Produtos"
        ? [
            search.nextElementSibling,
            search.nextElementSibling.nextElementSibling,
          ]
        : []),
    ]);
    cats.before(tools);
    const bar = body.querySelector("nav");
    if (page === "PDV") {
      const receipt = block(
        "basketPanel",
        "<h3>" + lineIcon("PDV") + " Pedido atual</h3>",
      );
      const lines = block("basketLines");
      if (!cart.length)
        lines.innerHTML =
          '<div class="zero">' +
          lineIcon("PDV") +
          "<strong>Sacola vazia</strong>Selecione um produto para começar.</div>";
      cart.forEach((i, j) => {
        const row = block(
          "basketRow",
          "<div><strong>" +
            i.qty +
            " × " +
            esc(i.name) +
            "</strong><small>" +
            esc([...i.extras, i.note].filter(Boolean).join(" · ")) +
            "</small></div><b>" +
            money(i.qty * i.price) +
            "</b>" +
            '<div class="qtyBtns">' +
            btn("−", "posQty(" + j + ",-1)") +
            "<span>" +
            i.qty +
            "</span>" +
            btn("+", "posQty(" + j + ",1)") +
            '</div><div class="lineTools">' +
            btn("Editar", "detail(" + i.id + "," + j + ")") +
            btn("Remover", "cart.splice(" + j + ",1);changed(" + j + ")") +
            "</div>",
        );
        lines.append(row);
      });
      bar.remove();
      const browse = block("posBrowse");
      browse.append(tools, cats, $("#list"));
      body.append(browse, receipt);
      receipt.append(lines);
      if (lastSale && order(lastSale))
        receipt
          .querySelector("h3")
          .insertAdjacentHTML(
            "beforeend",
            btn(
              "Imprimir #" + lastSale,
              "receipt(" +
                lastSale +
                "," +
                (order(lastSale).paid ? 2 : 0) +
                ")",
            ),
          );
      posControls(receipt);
    } else bar.remove();
  }
  if (page === "Configurações") {
    const sections = block("settingsGrid");
    let panel;
    for (const el of [...body.children]) {
      if (el.tagName === "H3") {
        panel = block("settingsPanel");
        sections.append(panel);
      }
      if (el.tagName !== "BUTTON") panel.append(el);
    }
    if (s.company) {
      const c = s.company;
      sections.append(
        block(
          "settingsPanel",
          "<h3>Cadastro da empresa</h3>" +
            field("storeName", "Nome exibido na loja", h.name) +
            [
              ["Razão social", c.legalName],
              ["Nome fantasia", c.tradeName],
              ["CNPJ", c.cnpj],
              ["Contato", c.contact],
              ["CEP", c.cep],
            ]
              .map(([k, x], j) =>
                field(
                  ["legalName", "tradeName", "cnpj", "contact", "cep"][j],
                  k,
                  x,
                ),
              )
              .join(""),
        ),
      );
    }
    group("settingsActions", [...body.children]);
    const zones = sections.querySelector("#zones");
    zones.parentElement.hidden = true;
    const rows = block("zoneRows");
    zones.parentElement.before(
      block("zonesTitle", "<strong>Bairros e taxas</strong>"),
      rows,
    );
    rows.insertAdjacentHTML("afterend", btn("+ Bairro", "addZone()"));
    body.prepend(sections);
    Object.entries(h.zones).forEach(([name, fee]) => addZone(name, reais(fee)));
  }
  if (page === "Clientes") {
    group("findBar", [...body.children].slice(0, 3));
    $("#find").onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        q = v("find");
        draw();
      }
    };
  }
}
