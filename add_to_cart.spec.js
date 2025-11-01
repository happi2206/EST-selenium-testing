/*
npm i selenium-webdriver chromedriver
node add_to_cart.spec.js
HEADLESS=1 node add_to_cart.spec.js
*/

const path = require('path');
const { promises: fs } = require('fs');
const { Builder, By, Key, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
require('chromedriver');

const HOME_URL = 'https://ecommerce-playground.lambdatest.io/';
const DEFAULT_TIMEOUT = 16000;
const PRODUCT_QUERY = 'macbook';   // change if needed
const EXPECTED_NAME  = /mac\s*book/i;

const S = {
  searchInput: By.css('input[name="search"]'),
  productCards: By.css('.product-layout, .product-thumb, .product-grid .product-thumb, .product-list .product-thumb'),
  productTitle: By.css('h4 a, h4 > a, .product-title a'),
  // Common add-to-cart buttons across themes
  addToCartInCard: [
    By.css('button[onclick*="cart.add"]'),
    By.css('button[aria-label="Add to Cart"]'),
    By.css('.btn.btn-cart'),
    By.css('.button-group button:nth-child(1)'),
    By.css('i.fa-shopping-cart, i.icon-cart, span:contains("Add to Cart")')
  ],
  // Success alert/message
  successAlert: [
    By.css('.alert.alert-success'),
    By.css('#notification .alert-success'),
    By.css('.toast.toast-success, .notify-success')
  ],
  // Mini cart and cart page
  cartLink: [
    By.css('#cart > button, .cart > button, a[title="Shopping Cart"], a[href*="checkout/cart"]'),
    By.css('a[onclick*="cart"], .btn-inverse')
  ],
  // Cart table on cart page
  cartTableRows: By.css('#content table tbody tr, .table.table-bordered tbody tr'),
  cartProductName: By.css('td:nth-child(2) a, .text-left a'),
  cartQuantityInput: By.css('input[name*="quantity"]'),
  cartTotalCell: By.css('td:nth-child(6), .text-right:last-child')
};

async function saveShot(driver, name) {
  const data = await driver.takeScreenshot();
  const p = path.resolve(process.cwd(), name);
  await fs.writeFile(p, data, 'base64');
  console.log(`Screenshot: ${p}`);
}

async function waitForAnyLocated(driver, locators, timeout = DEFAULT_TIMEOUT) {
  return driver.wait(async () => {
    for (const locator of locators) {
      const els = await driver.findElements(locator);
      if (els.length) return true;
    }
    return false;
  }, timeout);
}

async function findFirst(driver, locators) {
  for (const locator of locators) {
    const els = await driver.findElements(locator);
    if (els.length) return els[0];
  }
  return null;
}

async function waitProductsOrEmpty(driver) {
  await driver.wait(async () => {
    const cards = await driver.findElements(S.productCards);
    if (cards.length > 0) return true;
    const empties = await driver.findElements(By.css('#content .alert, #content p, .no-results, .empty'));
    for (const e of empties) { try { if (await e.isDisplayed()) return true; } catch {} }
    return false;
  }, DEFAULT_TIMEOUT, 'Timed out waiting for products or empty state');
}

async function openCartPage(driver) {
  // Try a direct cart link first
  const link = await findFirst(driver, S.cartLink);
  if (link) {
    try {
      await link.click();
    } catch {
      await driver.executeScript('arguments[0].click();', link);
    }
    // If this didn’t navigate, fall back to direct URL
    await driver.sleep(300);
  }
  const url = new URL(HOME_URL);
  url.search = 'route=checkout/cart';
  await driver.get(url.toString());
  await driver.wait(until.urlContains('route=checkout/cart'), DEFAULT_TIMEOUT);
  await driver.wait(until.elementsLocated(S.cartTableRows), DEFAULT_TIMEOUT);
}

(async function main() {
  const options = new chrome.Options();
  options.addArguments('--disable-dev-shm-usage', '--no-sandbox', '--window-size=1280,800');
  if (process.env.HEADLESS) options.addArguments('--headless=new');

  const driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
  try {
    await driver.manage().setTimeouts({ implicit: 0, pageLoad: 20000, script: 10000 });

    // 1) Open site and search for a known product
    await driver.get(HOME_URL);
    const searchBox = await driver.wait(until.elementLocated(S.searchInput), DEFAULT_TIMEOUT);
    await searchBox.clear();
    await searchBox.sendKeys(PRODUCT_QUERY, Key.ENTER);

    // 2) Wait for results or empty
    await waitProductsOrEmpty(driver);

    // 3) Click add-to-cart on the first card that looks like the expected product
    const cards = await driver.findElements(S.productCards);
    if (!cards.length) throw new Error(`No results for query "${PRODUCT_QUERY}"`);

    let clicked = false;
    for (const card of cards) {
      try {
        const tEl = await card.findElement(S.productTitle).catch(() => null);
        const title = tEl ? (await tEl.getText()).trim() : '';
        // Prefer a MacBook card if present
        if (EXPECTED_NAME.test(title) || !title) {
          // Find an add-to-cart control within this card
          let btn = null;
          for (const loc of S.addToCartInCard) {
            const els = await card.findElements(loc);
            if (els.length) { btn = els[0]; break; }
          }
          if (!btn) continue;
          await driver.executeScript('arguments[0].scrollIntoView({block:"center"});', btn);
          try { await btn.click(); } catch { await driver.executeScript('arguments[0].click();', btn); }
          clicked = true;
          break;
        }
      } catch {}
    }
    if (!clicked) throw new Error('Could not find an Add to Cart button in the results');

    // 4) Wait for success alert or mini notification
    await waitForAnyLocated(driver, S.successAlert, DEFAULT_TIMEOUT).catch(() => {});
    const alertEl = await findFirst(driver, S.successAlert);
    if (alertEl) {
      const msg = (await alertEl.getText()).trim();
      console.log('Success message:', msg);
    }

    // 5) Open the cart page and verify line item
    await openCartPage(driver);

    const rows = await driver.findElements(S.cartTableRows);
    let found = false;
    for (const row of rows) {
      try {
        const nameEl = await row.findElement(S.cartProductName).catch(() => null);
        const qtyEl  = await row.findElement(S.cartQuantityInput).catch(() => null);
        const title = nameEl ? (await nameEl.getText()).trim() : '';
        const qty   = qtyEl ? (await qtyEl.getAttribute('value')) : '1';
        if (EXPECTED_NAME.test(title)) {
          console.log(`Cart contains: "${title}" x${qty}`);
          if (parseInt(qty, 10) >= 1) found = true;
          break;
        }
      } catch {}
    }
    if (!found) throw new Error('Expected product not found in cart');

    await saveShot(driver, 'add_to_cart_cartpage.png');
    console.log('Add to Cart test passed.');
  } catch (e) {
    console.error('Test failed:', e.stack || e);
    process.exitCode = 1;
  } finally {
    await driver.quit();
  }
})();
