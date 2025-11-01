/*
npm i selenium-webdriver chromedriver
node filter.manufacturer.spec.js
HEADLESS=1 node filter.manufacturer.spec.js
*/
const path = require('path');
const { promises: fs } = require('fs');
const { Builder, By, Key, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
require('chromedriver');

const HOME_URL = 'https://ecommerce-playground.lambdatest.io/';
const DEFAULT_TIMEOUT = 16000;

const S = {
  searchInput: By.css('input[name="search"]'),
  productCards: By.css('.product-layout, .product-thumb, .product-grid .product-thumb'),
  productTitle: By.css('h4 a, h4 > a'),
  productManufacturer: By.css('.manufacturer a, .manufacturer, .brand a, .brand, .product-manufacturer, .caption .manufacturer'),
  pageHeading: By.css('#content h1, .page-title, .product-title'),
  manufacturerIndexLinks: By.xpath("//div[@id='content']//a[normalize-space()]")
};

async function saveShot(driver, name) {
  const data = await driver.takeScreenshot();
  const filePath = path.resolve(process.cwd(), name);
  await fs.writeFile(filePath, data, 'base64');
  console.log(`Screenshot: ${filePath}`);
}

async function waitProductsOrEmpty(driver, to = DEFAULT_TIMEOUT) {
  await driver.wait(async () => {
    const cards = await driver.findElements(S.productCards);
    if (cards.length > 0) return true;
    const msgs = await driver.findElements(By.css('#content .alert, #content p, .no-results, .empty'));
    for (const m of msgs) { try { if (await m.isDisplayed()) return true; } catch {} }
    return false;
  }, to, 'Timed out waiting for products or empty state');
}

async function getProducts(driver) {
  const cards = await driver.findElements(S.productCards);
  const out = [];
  for (const c of cards) {
    try {
      if (!(await c.isDisplayed())) continue;
      const tEl = await c.findElement(S.productTitle).catch(() => null);
      const title = tEl ? (await tEl.getText()).trim() : '';
      if (!title) continue;
      const mans = [];
      for (const me of await c.findElements(S.productManufacturer)) {
        try { const tx = (await me.getText()).trim(); if (tx) mans.push(tx); } catch {}
      }
      out.push({ title, manufacturers: mans });
    } catch {}
  }
  return out;
}

function matchBrand(p, brand) {
  const n = brand.toLowerCase();
  return p.title.toLowerCase().includes(n) || p.manufacturers.some(m => m.toLowerCase().includes(n));
}

// Go directly to the manufacturer index to avoid non interactable menu items
async function gotoManufacturerIndex(driver) {
  const url = new URL(HOME_URL);
  url.search = 'route=product/manufacturer';
  await driver.get(url.toString());
  await driver.wait(until.urlMatches(/product\/manufacturer/i), DEFAULT_TIMEOUT);
  await driver.wait(until.elementsLocated(S.manufacturerIndexLinks), DEFAULT_TIMEOUT);
}

// Open a specific brand page; if clicking fails, use JS click or navigate to href
async function openBrandPage(driver, brand) {
  await gotoManufacturerIndex(driver);
  const lower = brand.toLowerCase();
  const all = await driver.findElements(S.manufacturerIndexLinks);

  for (const a of all) {
    try {
      const text = (await a.getText()).trim().toLowerCase();
      if (!text || !text.includes(lower)) continue;

      const href = await a.getAttribute('href');

      try {
        await driver.executeScript('arguments[0].scrollIntoView({block:"center"});', a);
        await driver.wait(until.elementIsVisible(a), 3000).catch(() => {});
        await a.click();
      } catch {
        try {
          await driver.executeScript('arguments[0].click();', a);
        } catch {
          if (href) {
            await driver.get(href);
          } else {
            throw new Error('Brand link not interactable and no href found');
          }
        }
      }

      await driver.wait(async () => {
        const url = await driver.getCurrentUrl();
        if (/product\/manufacturer\/info/i.test(url)) return true;
        const h = await driver.findElements(S.pageHeading);
        if (h.length) {
          const ht = (await h[0].getText()).trim().toLowerCase();
          if (ht.includes(lower)) return true;
        }
        const cards = await driver.findElements(S.productCards);
        return cards.length > 0;
      }, DEFAULT_TIMEOUT, `Timed out opening brand ${brand}`);

      return;
    } catch {}
  }
  throw new Error(`Brand link not found on manufacturer index: ${brand}`);
}

async function verifyBrand(driver, brand) {
  const shot = `brand_${brand.toLowerCase()}.png`;
  await openBrandPage(driver, brand);
  await waitProductsOrEmpty(driver);
  const prods = await getProducts(driver);

  if (!prods.length) {
    await saveShot(driver, shot);
    throw new Error(`No products rendered for ${brand}`);
  }

  const bad = prods.filter(p => !matchBrand(p, brand));
  if (bad.length) {
    await saveShot(driver, shot);
    throw new Error(`Non-${brand} items present: ` + bad.map(b => b.title).join(' | '));
  }

  await saveShot(driver, shot);
  console.log(`Verified ${brand}. Count: ${prods.length}`);
}

(async function main() {
  const options = new chrome.Options();
  options.addArguments('--disable-dev-shm-usage', '--no-sandbox', '--window-size=1280,720');
  if (process.env.HEADLESS) options.addArguments('--headless=new');

  const driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();

  try {
    await driver.manage().setTimeouts({ implicit: 0, pageLoad: 20000, script: 10000 });
    await driver.get(HOME_URL);

    
    const box = await driver.findElements(S.searchInput);
    if (box.length) {
      await box[0].clear();
      await box[0].sendKeys('a', Key.ENTER);
      await waitProductsOrEmpty(driver);
    }

    await verifyBrand(driver, 'Apple');
    await verifyBrand(driver, 'Canon');

    console.log('Manufacturer checks completed successfully.');
  } catch (e) {
    console.error('Test failed:', e.stack || e);
    process.exitCode = 1;
  } finally {
    await driver.quit();
  }
})();
