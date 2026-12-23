const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => console.error(e.message));
    await page.goto(process.argv[2]);
    await page
      .locator('input[type=password]')
      .first()
      .waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    if (
      !(await page.evaluate(
        () => crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined',
      ))
    )
      throw Error('No cross-origin isolation');
    console.log('Browser isolation and password form verified');
  } finally {
    await browser.close();
  }
})();
