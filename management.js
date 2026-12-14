import { parse } from "csv-parse/sync";
import { randomUUID, scryptSync } from "node:crypto";
import { check, run, initial } from "./engine.js";
const roots = () => JSON.parse(process.env.STAFF || "[]");
const printRoles = ["admin", "gerente", "caixa", "cozinha"];
function printState(s, b, u) {
  if (!printRoles.includes(u?.role)) return {};
  const p = s.printer;
  const here = !!p && p.station === b.station;
  return {
    printer: {
      active: !!p,
      here,
      count: p?.queue.length || 0,
      next: here ? p.queue[0] : undefined,
      last: p?.last,
    },
  };
}
function printCommand(s, b, u) {
  check(
    printRoles.includes(u?.role) &&
      typeof b.station === "string" &&
      /^[a-f0-9-]{36}$/.test(b.station),
    "Acesso inválido",
  );
  const p = s.printer;
  if (b.action === "enable" || b.action === "disable") {
    check(["admin", "gerente"].includes(u.role), "Acesso inválido");
    check(b.rev === s.rev, "Dados atualizados. Confira a impressora.");
    if (b.action === "enable")
      s.printer = { station: b.station, queue: p?.queue || [], last: p?.last };
    else delete s.printer;
    s.rev++;
    return {};
  }
  check(p && p.station === b.station, "Confira a estação de impressão.");
  const job = p.queue[0];
  check(job && job.job === b.job, "Confira a fila de impressão.");
  if (b.action === "take") {
    if (job.claimed) return {};
    const o = s.orders.find((x) => x.id === job.id);
    const selected = o?.items.filter(
      (i) => !job.round || i.round === job.round,
    );
    if (
      !o ||
      !selected.length ||
      ["Finalizado", "Cancelado", "Transferido"].includes(o.status)
    ) {
      p.queue.shift();
      s.rev++;
      return {};
    }
    job.claimed = randomUUID();
    s.rev++;
    // Respeita as restrições de dados do perfil da cozinha.
    const order = {
      ...run(s, { op: "read" }, u).orders.find((x) => x.id === job.id),
    };
    if (job.round) {
      order.items = order.items.filter((i) => i.round === job.round);
      order.at = job.at;
    }
    return { order, claimed: job.claimed };
  }
  check(
    job.claimed &&
      job.claimed === b.claimed &&
      ["done", "retry"].includes(b.action),
    "Confira a fila.",
  );
  if (b.action === "retry") delete job.claimed;
  else {
    p.last = job.id;
    p.queue.shift();
  }
  s.rev++;
  return {};
}

export function execute(s, b, u) {
  if (b.op === "printer") return printCommand(s, b, u);
  if (b.op === "order" && s.printer) {
    const rev = s.rev;
    const result = run(s, b, u);
    // O lançamento e a fila são gravados juntos. Reenvios não mudam a revisão.
    if (s.rev !== rev) {
      const order = s.orders.find((o) => o.id === result.id);
      if (order && order.status !== "Finalizado") {
        s.printer.queue.push({
          job: randomUUID(),
          id: order.id,
          at: new Date().toISOString(),
          round: order.table ? order.items.at(-1).round : 0,
        });
      }
    }
    return result;
  }
  if (b.op === "read")
    return {
      ...run(s, b, u),
      ...printState(s, b, u),
      ...(u?.role === "admin" && s.company ? { company: s.company } : {}),
      ...(u?.role && s.company
        ? {
            receiptCompany: {
              tradeName: s.company.tradeName,
              cnpj: s.company.cnpj,
            },
          }
        : {}),
      staff:
        u?.role === "admin"
          ? (s.staff || []).map(({ name, role, enabled }) => ({
              name,
              role,
              enabled,
            }))
          : [],
    };
  if (!["staff", "preview", "import"].includes(b.op)) return run(s, b, u);
  check(
    ["admin", "gerente"].includes(u?.role) &&
      (b.op === "staff" || s.rev === b.rev),
    "Dados ou acesso inválidos",
  );
  let event = { who: u.name, op: b.op, at: new Date().toISOString() };
  if (b.op === "staff") {
    let { name, role, password, enabled } = b;
    check(
      u.role === "admin" &&
        typeof name === "string" &&
        name.trim() === name &&
        name.length <= 40 &&
        name &&
        name !== "Site" &&
        !roots().some((x) => x.name === name) &&
        ["admin", "gerente", "cozinha", "caixa", "garcom"].includes(role),
    );
    s.staff ??= [];
    let old = s.staff.find((x) => x.name === name);
    // Impede que o administrador logado remova o próprio acesso.
    check(
      name !== u.name || (role === "admin" && enabled),
      "Você não pode desativar nem rebaixar o próprio acesso",
    );
    check(
      (typeof password === "string" &&
        password.length >= 12 &&
        password.length <= 200) ||
        (old && !password),
      "Confira a senha. Mínimo de 12 caracteres.",
    );
    let salt = randomUUID(),
      record = {
        ...old,
        name,
        role,
        enabled: !!enabled,
        ...(password
          ? { salt, hash: scryptSync(password, salt, 64).toString("hex") }
          : {}),
      };
    s.staff = s.staff.filter((x) => x.name !== name);
    s.staff.push(record);
    Object.assign(event, { name, role, enabled });
  } else {
    let rows = parse(b.csv, {
        delimiter: ";",
        bom: true,
        skip_empty_lines: true,
      }),
      base = initial().products;
    check(
      rows.shift()[1] === "Produto" && rows.length === base.length,
      "Confira o CSV original de 86 linhas",
    );
    let changes = [];
    rows.forEach(([cat, name, desc, value, file], j) => {
      let p = base[j],
        old = s.products.find((x) => x.id === p.id);
      check(
        old &&
          p.name === name &&
          file === (p.photo ? String(p.id).padStart(3, "0") + ".png" : "") &&
          cat &&
          /^\d+,\d\d$/.test(value),
        "Confira nomes, ordem, preços e arquivos originais",
      );
      let next = {
        cat,
        name,
        desc,
        price: Number(value.replace(",", "")),
        photo: p.photo,
      };
      check(Number.isSafeInteger(next.price));
      for (let k in next)
        if (old[k] !== next[k]) {
          changes.push({ id: p.id, campo: k, antes: old[k], depois: next[k] });
          if (b.op === "import") old[k] = next[k];
        }
    });
    if (b.op === "preview") return { changes, revision: s.rev };
    check(b.confirm === s.rev);
    event.changes = changes;
  }
  s.rev++;
  s.log.push(event);
  return {};
}
export async function upload(b, u) {
  check(["admin", "gerente"].includes(u?.role));
  let url = process.env.SUPABASE_URL,
    secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  check(url && secret, "Banco de imagens pendente");
  let bytes = Buffer.from(b.image, "base64");
  check(
    bytes.length < 1300000 &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP",
  );
  let path = "docelu/" + randomUUID() + ".webp",
    r = await fetch(url + "/storage/v1/object/" + path, {
      method: "POST",
      headers: {
        apikey: secret,
        Authorization: "Bearer " + secret,
        "Content-Type": "image/webp",
      },
      body: bytes,
    });
  check(r.ok, "Confira o armazenamento de imagens");
  return { url: url + "/storage/v1/object/public/" + path };
}
