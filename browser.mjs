import { chromium } from "playwright";
import binary from "@sparticuz/chromium";
import assert from "node:assert/strict";
let browser = await chromium.launch({
    args: binary.args,
    executablePath: await binary.executablePath(),
  }),
  p = await browser.newPage(),
  errors = [];
p.on("pageerror", (e) => {
  console.error(e);
  errors.push(e);
});
p.setDefaultTimeout(4000);
try {
  for (let width of [390, 1366]) {
    await p.setViewportSize({ width, height: 844 });
    await p.goto("http://127.0.0.1:3000");
    await p.click(".cta");
    assert.equal(await p.locator(".rowProduct").count(), 86);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.screenshot({ path: "/tmp/menu" + width + ".png" });
    await p.locator(".rowProduct").first().click();
    await p.getByText("Salvar na sacola").click();
    await p.locator("nav button:nth-child(3)").click();
    assert(await p.getByText("Confirmar pedido").isDisabled());
    await p.keyboard.press("Escape");
  }
  await p.goto("http://127.0.0.1:3000/painel");
  await p.fill("#user", "Teste");
  await p.fill("#pass", process.env.TEST_PASS);
  await p.getByText("Entrar").click();
  await p.getByText("PDV", { exact: true }).click();
  await p.waitForSelector(".item");
  await p.locator(".item").first().click();
  await p.getByText("Salvar na sacola").click();
  await p.locator("nav .gold").click();
  await p.getByText("Lançar pedido").click();
  await p.getByText("Comanda", { exact: true }).click();
  await p.pdf({ path: "/tmp/print.pdf" });
  assert.equal(errors.length, 0);
  console.log("OK");
} finally {
  await browser.close();
}
