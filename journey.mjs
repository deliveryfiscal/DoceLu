import { chromium } from "playwright";
import c from "@sparticuz/chromium";
import assert from "node:assert/strict";
let b = await chromium.launch({
    args: c.args,
    executablePath: await c.executablePath(),
  }),
  p = await b.newPage();
p.setDefaultTimeout(4500);
p.on("pageerror", console.error);
let shot = async (n) => {
  await p.waitForTimeout(350);
  await p.screenshot({ path: "/tmp/" + n + ".png" });
};
try {
  await p.goto("http://127.0.0.1:3133");
  await p.waitForSelector(".quick");
  for (let width of [320, 360, 430, 768, 1440, 390]) {
    await p.setViewportSize({ width, height: 844 });
    console.log(
      width,
      await p.evaluate(() => document.documentElement.scrollWidth),
    );
  }
  await shot("after");
  await p.locator(".mini .quick").first().click();
  await p.waitForTimeout(2200);
  await p.click(".floating");
  await shot("bag");
  await p.click("dialog .gold");
  await p.fill("#customer", "Teste");
  await p.fill("#phone", "11999999999");
  await shot("checkout");
  await p.click("dialog .gold");
  await p.getByText("Acompanhar pedido").click();
  await p.waitForSelector("#tracking article");
  await shot("history");
  await p.keyboard.press("Escape");
  await p.click(".cta");
  assert.equal(await p.locator(".rowProduct").count(), 86);
  await shot("menu");
  await p.locator(".rowProduct .openProduct").nth(1).click();
  await shot("detail");
  console.log("OK");
} finally {
  await b.close();
}
