const { Builder, By, Key, until } = require('selenium-webdriver');
const assert = require('assert');
const chrome = require('selenium-webdriver/chrome');
require('chromedriver');

(async function testSearch() {
  const options = new chrome.Options();
  if (process.env.HEADLESS) options.addArguments('--headless','--disable-gpu','--no-sandbox');

  const driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
  try {
    await driver.get('https://ecommerce-playground.lambdatest.io/');

    // Find the search input by trying several selectors each time you need it
    async function findSearchInput() {
      const sels = [
        By.name('search'),
        By.css('input[name="search"]'),
        By.css('#search input'),
        By.css('input.form-control[name="search"]')
      ];
      for (const sel of sels) {
        const els = await driver.findElements(sel);
        if (els.length) return els[0];
      }
      throw new Error('Search input not found');
    }

    // 1) Type query and submit
    const input = await findSearchInput();
    await input.clear();
    await input.sendKeys('laptop', Key.ENTER);

    // 2) Wait for results to exist (use locator, not previously found elements)
    const productCardLocator = By.css('.product-layout, .product-thumb, .product-list .product-thumb');
    await driver.wait(until.elementsLocated(productCardLocator), 10000);

    // 3) Collect titles with a small stale-safe helper
    const productTitleLocator = By.css('.product-layout h4 a, .product-thumb h4 a, .product-list .product-thumb h4 a');

    async function getTexts(locator) {
      // Re-query and map to text. If any go stale, retry once.
      const els = await driver.findElements(locator);
      try {
        const texts = [];
        for (const el of els) {
          const t = (await el.getText()).trim();
          if (t) texts.push(t);
        }
        return texts;
      } catch (e) {
        // one more re-query if a stale happens during mapping
        const els2 = await driver.findElements(locator);
        const texts = [];
        for (const el of els2) {
          const t = (await el.getText()).trim();
          if (t) texts.push(t);
        }
        return texts;
      }
    }

    const titles = await getTexts(productTitleLocator);
    assert.ok(titles.length > 0, 'Expected at least one product in search results');
    const hasLaptop = titles.some(t => /laptop/i.test(t));
    console.log('Found product titles:', titles);
    console.log(hasLaptop
      ? 'At least one product title contains "laptop".'
      : 'No product title contains "laptop", but results exist.');

    // 4) Open the first product: re-find right before clicking to avoid stale
    const anchorsNow = await driver.findElements(productTitleLocator);
    if (anchorsNow.length > 0) {
      await anchorsNow[0].click();
      await driver.wait(until.elementLocated(By.css('#content h1, .product-title, .product-info h1')), 10000);
      const h1 = await driver.findElement(By.css('#content h1, .product-title, .product-info h1')).getText();
      console.log('Opened product page:', h1.trim());
    }

    console.log('Search test completed successfully.');
  } catch (err) {
    console.error('Test failed:', err.message || err);
    process.exitCode = 1;
  } finally {
    await driver.quit();
  }
})();
