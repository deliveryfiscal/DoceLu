import { remote, sync } from "../remote.js";
import { login, execute, upload } from "../management.js";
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
    if (process.env.DOCE_SYNC_SECRET && req.method === "GET") {
      let id = new URL(req.url, "https://localhost").searchParams.get("image");
      if (!/^[a-f0-9-]{36}$/.test(id)) throw Error();
      let image = await sync("image", { id });
      if (!image) throw Error();
      res.setHeader("Content-Type", "image/webp");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "public,max-age=31536000,immutable");
      return res.end(Buffer.from(image, "base64"));
    }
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
    if (process.env.DOCE_SYNC_SECRET)
      return res.end(
        JSON.stringify(await remote(b, req.headers.authorization)),
      );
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
        if (b.op !== "read" || req.headers.authorization)
          throw Error("Banco pendente");
        return res.end(JSON.stringify(run(initial(), b, null)));
      }
      if (fs.existsSync("state.json"))
        s = JSON.parse(fs.readFileSync("state.json"));
    }
    s ??= initial();
    user = login(s, req.headers.authorization);
    if (b.op === "upload") {
      if (db) await db.query("commit");
      return res.end(JSON.stringify(await upload(b, user)));
    }
    let result = execute(s, b, user);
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
          /^(Confira|Acesso|Banco|Abra|Estoque|Preço|Atendimento|Dados|Você|Informe|Telefone|Produto|Pedido|Observação|Endereço|Motivo|Descrição|Notas)/.test(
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
