import { chromium } from "@playwright/test";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
await p.goto("http://127.0.0.1:8792/index.html?combine=1&flow=dots#/view/c1?picks=digital:customer,digital:internet-banking,identity:identity,platform:email-system");
await p.waitForSelector("[data-canvas][data-state=ready]");
await p.waitForTimeout(800);
await p.screenshot({ path: "/tmp/claude-0/s/852566790164/scratchpad/picks.png" });
console.log(await p.locator("path.arc-edge").evaluateAll((ps) => ps.map((e) => e.getAttribute("data-edge-from") + ">" + e.getAttribute("data-edge-to") + " " + e.getAttribute("class")).join("\n")));
await b.close();
