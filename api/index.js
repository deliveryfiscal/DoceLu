import { initial, run } from "../engine.js";
import fs from "node:fs";
import pg from "pg";
import { timingSafeEqual, createHash } from "node:crypto";
const hash = (x) => createHash("sha256").update(x).digest(),
  pool = process.env.DATABASE_URL
    ? new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 })
    : null;
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  let db;
  try {
    if (req.method !== "POST" || req.headers["x-doce"] !== "1") throw Error();
    let raw = "";
    if (!req.body) {
      req.setEncoding("utf8");
      for await (let c of req) {
        raw += c;
        if (raw.length > 2000000) throw Error();
      }
    }
    let b = req.body || JSON.parse(raw),
      user;
    if (req.headers.authorization) {
      let [name, password] = JSON.parse(
          decodeURIComponent(req.headers.authorization.slice(7)),
        ),
        u = JSON.parse(process.env.STAFF || "[]").find((x) => x.name === name);
      if (
        !u ||
        !u.password ||
        !timingSafeEqual(hash(password), hash(u.password))
      )
        throw Error("Acesso inválido");
      user = { name, role: u.role };
    }
    let s;
    if (pool) {
      db = await pool.connect();
      await db.query("begin");
      s = (
        await db.query(
          "select data from doce_private.state where id=1 for update",
        )
      ).rows[0]?.data;
    } else {
      if (process.env.VERCEL) {
        if (b.op !== "read" || user) throw Error("Banco pendente");
        return res.end(JSON.stringify(run(initial(), b, null)));
      }
      if (fs.existsSync("state.json"))
        s = JSON.parse(fs.readFileSync("state.json"));
    }
    let result = run((s ??= initial()), b, user);
    if (b.op !== "read") {
      if (db)
        await db.query("update doce_private.state set data=$1 where id=1", [s]);
      else {
        fs.writeFileSync("state.tmp", JSON.stringify(s), { mode: 0o600 });
        fs.renameSync("state.tmp", "state.json");
      }
    }
    if (db) await db.query("commit");
    res.end(JSON.stringify(result));
  } catch (e) {
    if (db) await db.query("rollback").catch(() => {});
    res.statusCode = 400;
    res.end(
      JSON.stringify({
        error:
          e.constructor === Error &&
          !e.code &&
          e.message.length < 110 &&
          /^(Confira|Acesso|Banco|Abra|Estoque|Preço|Atendimento|Dados)/.test(
            e.message,
          )
            ? e.message
            : "Operação recusada. Confira os dados e o acesso.",
      }),
    );
  } finally {
    db?.release();
  }
}
