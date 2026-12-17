// End-to-end UI test: drives the real app (server + built web) in headless Chrome
// through Idea -> Model -> Interview -> Review.
// Usage: node e2e/e2e.mjs [baseUrl] [screenshotDir]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:8080/';
const shots = process.argv[3] || 'e2e/screenshots';
mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`); };

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_|401/.test(m.text())) errors.push(m.text()); });
const shot = n => page.screenshot({ path: `${shots}/${n}.png`, fullPage: false });

try {
  await page.goto(base);
  // The static (browser-only) build signs in a demo user automatically.
  await page.getByRole('button', { name: /New project|New here\? Create an account/ }).first().waitFor();
  if (await page.getByRole('button', { name: 'New here? Create an account' }).count()) {
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    const email = `e2e-${Date.now()}@example.com`;
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('correct horse battery');
    await page.getByRole('button', { name: 'Create account' }).click();
  }
  await page.getByRole('button', { name: 'New project' }).waitFor();
  check('Sign-up lands on the projects screen', true);

  // Stage 1: Idea
  await page.getByRole('button', { name: 'New project' }).click();
  await page.locator('#idea').waitFor();
  check('Mapping is disabled with an empty idea', await page.getByRole('button', { name: 'Map it offline' }).isDisabled());
  await page.locator('#idea').fill('short');
  check('Idea under 20 characters keeps mapping disabled', await page.getByRole('button', { name: 'Map it offline' }).isDisabled());
  await page.locator('#idea').fill('<img src=x onerror="window.__xss=1">A portal where agencies invoice clients and clients pay online.');
  await page.waitForTimeout(800);
  check('Four plain-language settings are shown', (await page.locator('.setq').count()) === 4);
  await page.getByRole('button', { name: 'Agency client portal' }).click();
  await page.waitForTimeout(400);
  check('Sample fills the idea and its settings', (await page.locator('#idea').inputValue()).startsWith('A client portal for design agencies') && await page.getByRole('radio', { name: /Plan it all first/ }).getAttribute('aria-checked') === 'true');
  await shot('1-idea');
  await page.getByRole('button', { name: 'Use the reviewed model' }).click();

  // Stage 2: Model
  await page.getByText('Who uses it, and what it stores').waitFor();
  check('Model shows the reviewed sample badge', await page.getByText('Reviewed sample').isVisible());
  check('People editor lists 3 roles', (await page.locator('.ed-role').count()) === 3);
  check('Ownership graph draws 4 things + the organisation', (await page.locator('.graph svg g').count()) === 5);
  const before = await page.locator('.issue').count();
  check('Model checks raise anomalies', before > 0, `${before} checks`);
  const fileEditor = page.locator('.ed-ent').nth(1);
  await fileEditor.getByPlaceholder('Add a field, e.g. due_date').fill('approved_by');
  await fileEditor.getByRole('button', { name: 'Add field' }).click();
  await page.waitForTimeout(1200);
  check('Adding a field updates the model (and the checks see it)', await page.getByText('File.approved_by looks like').isVisible().catch(() => false) || (await fileEditor.locator('.frow').count()) === 4);
  await shot('2-model');
  await page.getByRole('button', { name: 'Confirm model' }).click();

  // Stage 3: Interview
  await page.locator('.qtext').waitFor();
  check('Interview opens on the cross-organisation question', (await page.locator('.qtext').textContent()).includes("Can one Agency ever see another Agency's data?"));
  check('Question carries ASVS and NIST tags', await page.locator('.qcard .tag.asvs').first().isVisible() && await page.locator('.qcard .tag.nist').first().isVisible());
  await page.locator('.qcard .tag.nist').first().click();
  check('Clicking a tag shows the control text', await page.locator('.popover').isVisible());
  await shot('3-interview');
  await page.keyboard.press('1');
  await page.waitForFunction(() => !document.querySelector('.qtext')?.textContent?.includes("another Agency's data"));
  check('Keyboard answer advances to the next question', true);
  let asked = 1;
  for (let i = 0; i < 80; i++) {
    const q = page.locator('.qtext');
    if (!(await q.count())) break;
    const text = await q.textContent();
    const multi = await page.getByRole('button', { name: /Save answer/ }).count();
    if (multi) {
      // Bolt's defect: only the owner may mark an invoice paid.
      await page.locator('.opt').first().click();
      await page.getByRole('button', { name: /Save answer/ }).click();
    } else {
      await page.locator('.opt').first().click();
    }
    asked++;
    await page.waitForFunction(t => document.querySelector('.qtext')?.textContent !== t, text, { timeout: 5000 }).catch(() => {});
  }
  check('Interview completes in a reasonable number of questions', asked > 10 && asked < 40, `${asked} answered`);
  check('Completion card is shown', await page.getByText('Interview complete').isVisible());
  await shot('3b-complete');
  await page.getByRole('button', { name: 'Review every decision' }).click();

  // Review
  await page.getByText('The full picture').waitFor();
  check('Review shows one matrix per stored thing', (await page.locator('table.mx').count()) === 4);
  check('Every cell is decided', await page.getByText('Every cell is decided').isVisible());
  const cell = page.getByLabel('client read invoice');
  await cell.selectOption('none');
  await page.waitForTimeout(500);
  check('Changing a matrix cell is kept as the creator\'s own decision', (await cell.getAttribute('class')).includes('ovr'));
  check('Other decisions list tenant, invite and default-role rules', await page.getByText('New accounts (invite or sign-up)').isVisible());
  await shot('3c-review');

  // Sources and safety
  await page.getByRole('button', { name: 'Standards' }).click();
  await page.locator('table.src').waitFor();
  check('Standards screen lists every rule', (await page.locator('table.src tbody tr').count()) === 13);
  await shot('4-sources');
  check('HTML in the idea never runs (XSS)', !(await page.evaluate(() => window.__xss)));

  // Persistence and isolation
  await page.goto(base);
  await page.locator('.pcard').first().waitFor();
  check('Project persists on the server', (await page.locator('.pcard').count()) === 1);

  // Same browser context (cookie session or localStorage), phone-sized viewport.
  const m = await ctx.newPage();
  await m.setViewportSize({ width: 390, height: 844 });
  await m.goto(base);
  await m.locator('.pcard button', { hasText: 'Open' }).first().click();
  await m.locator('.qcard, .card').first().waitFor();
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  check('No horizontal overflow at 390px', !overflow);
  await m.screenshot({ path: `${shots}/5-mobile.png` });
} catch (e) {
  check('Unexpected error', false, e.message.split('\n')[0]);
  await shot('error');
}
check('No console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
