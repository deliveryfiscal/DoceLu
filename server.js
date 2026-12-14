import http from "node:http";
import fs from "node:fs";
import api from "./api/index.js";
http
  .createServer((q, r) => {
    let p = q.url.split("?")[0];
    if (p === "/api") return api(q, r);
    if (["/", "/painel"].includes(p)) p = "/index.html";
    if (
      !/^\/[\w/.-]+$/.test(p) ||
      p.includes("..") ||
      !fs.statSync("public" + p, { throwIfNoEntry: false })?.isFile()
    ) {
      r.writeHead(404);
      return r.end();
    }
    r.setHeader(
      "Content-Type",
      {
        svg: "image/svg+xml",
        woff2: "font/woff2",
        html: "text/html; charset=utf-8",
        js: "text/javascript",
        css: "text/css",
        webp: "image/webp",
        zip: "application/zip",
        mp3: "audio/mpeg",
        jpg: "image/jpeg",
      }[p.split(".").pop()],
    );
    fs.createReadStream("public" + p).pipe(r);
  })
  .listen(3000, "127.0.0.1");
