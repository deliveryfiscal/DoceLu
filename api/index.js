import { remote, sync } from "../remote.js";
import { execute, upload } from "../management.js";
import { initial, run } from "../engine.js";
import { access, cookie, memoryLimiter, readCookie } from "../auth.js";
import fs from "node:fs";
import pg from "pg";
const pool = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 })
  : null;
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  let db,
    op = "";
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
    // "1" = painel (usa a sessão), "site" = vitrine (ignora a sessão, para
    // que um operador comprando pelo cardápio no mesmo navegador seja
    // tratado como cliente).
    let from = req.headers["x-doce"];
    if (req.method !== "POST" || !["1", "site"].includes(from)) throw Error();
    let raw = "";
    if (!req.body) {
      req.setEncoding("utf8");
      for await (let c of req) {
        raw += c;
        if (raw.length > 2000000) throw Error();
      }
    }
    let b = req.body || JSON.parse(raw);
    op = String(b?.op || "").slice(0, 20);
    let token = from === "1" ? readCookie(req.headers.cookie) : "",
      ip = String(
        req.headers["x-real-ip"] ||
          req.headers["x-forwarded-for"] ||
          req.socket?.remoteAddress ||
          "",
      )
        .split(",")[0]
        .trim()
        .slice(0, 60),
      secure =
        !!process.env.VERCEL || req.headers["x-forwarded-proto"] === "https",
      send = (r) => {
        if ("cookie" in r)
          res.setHeader("Set-Cookie", cookie(r.cookie, secure));
        res.end(JSON.stringify(r.result));
      };
    if (process.env.DOCE_SYNC_SECRET) return send(await remote(b, token, ip));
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
        if (b.op !== "read" || token) throw Error("Banco pendente");
        return res.end(JSON.stringify(run(initial(), b, null)));
      }
      if (fs.existsSync("state.json"))
        s = JSON.parse(fs.readFileSync("state.json"));
    }
    s ??= initial();
    let a = await access(s, b, token, ip, memoryLimiter);
    if ("result" in a) {
      if (db) await db.query("commit");
      return send(a);
    }
    if (b.op === "upload") {
      if (db) await db.query("commit");
      return res.end(JSON.stringify(await upload(b, a.user)));
    }
    let result = execute(s, b, a.user);
    if (b.op === "read" && a.expired) result.expired = true;
    if (!["read", "history", "rev"].includes(b.op)) {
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
    let shown =
      (e.expose && e.message.length < 200) ||
      (e.constructor === Error &&
        !e.code &&
        e.message.length < 140 &&
        /^(Confira|Acesso|Banco|Abra|Estoque|Preço|Atendimento|Dados|Você|Informe|Telefone|Produto|Pedido|Observação|Endereço|Motivo|Descrição|Notas)/.test(
          e.message,
        ));
    // Erro interno não exibido ao usuário: registra nos logs do servidor
    // (sem o corpo da requisição, que pode conter senha).
    if (!shown)
      console.error("api", op, e.constructor?.name, e.code || "", e.message);
    res.end(
      JSON.stringify({
        error: shown
          ? e.message
          : "Operação recusada. Confira os dados e o acesso.",
      }),
    );
  } finally {
    db?.release();
  }
}
