import { parse } from "csv-parse/sync";
import {
  randomUUID,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { check, run, initial } from "./engine.js";
const digest = (x) => createHash("sha256").update(x).digest(),
  roots = () => JSON.parse(process.env.STAFF || "[]");
export function login(s, header) {
  if (!header) return null;
  let [name, pw] = JSON.parse(decodeURIComponent(header.slice(7))),
    root = roots().find((x) => x.name === name),
    u = s.staff?.find((x) => x.name === name);
  check(
    root
      ? root.password && timingSafeEqual(digest(pw), digest(root.password))
      : u?.enabled &&
          timingSafeEqual(
            scryptSync(pw, u.salt, 64),
            Buffer.from(u.hash, "hex"),
          ),
    "Acesso inválido",
  );
  return { name, role: (root || u).role };
}
export function execute(s, b, u) {
  if (b.op === "read")
    return {
      ...run(s, b, u),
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
    ["admin", "gerente"].includes(u?.role) && s.rev === b.rev,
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
        ["admin", "gerente", "cozinha", "caixa"].includes(role),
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
