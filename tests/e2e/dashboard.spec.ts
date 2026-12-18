import { expect, test, type Page } from '@playwright/test';

const SIM = '?sim=1';

/** Collecte les erreurs console / page (dont violations CSP). */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

async function ready(page: Page): Promise<void> {
  await page.goto(SIM);
  await expect(page.getByRole('status', { name: /Biais du timeframe 1h : (?!calcul)/ })).toBeVisible({ timeout: 15_000 });
}

test('charge les 8 cartes avec notes et biais, sans erreur', async ({ page }) => {
  const errors = watchErrors(page);
  await ready(page);
  for (const name of ['Prix / Vegas / Pivots', 'Carnet', 'Funding', 'OI vs prix', 'Ratio L/S', 'Liquidations', 'Basis', 'Flux ETF']) {
    await expect(page.getByRole('region', { name: new RegExp(name) })).toBeVisible();
  }
  await expect(page.getByText('SIMULÉ')).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('changement d\'actif et de timeframe : l\'URL et le biais suivent', async ({ page }) => {
  const errors = watchErrors(page);
  await ready(page);
  const [asset, tf] = [page.getByRole('combobox').nth(0), page.getByRole('combobox').nth(1)];
  await asset.selectOption('ETH');
  await tf.selectOption('4h');
  await expect(page).toHaveURL(/#ETH-4h$/);
  await expect(page.getByRole('status', { name: /Biais du timeframe 4h : (?!calcul)/ })).toBeVisible({ timeout: 10_000 });
  // SOL : pas d'ETF => carte n/a
  await asset.selectOption('SOL');
  await expect(page.getByRole('listitem').filter({ hasText: 'Flux ETF : n/a' })).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('le hash de l\'URL est lu à l\'arrivée et la sélection survit au rechargement', async ({ page }) => {
  await page.goto(`${SIM}#SOL-1D`);
  await expect(page.getByRole('combobox').nth(0)).toHaveValue('SOL');
  await expect(page.getByRole('combobox').nth(1)).toHaveValue('1D');
  await page.getByRole('combobox').nth(1).selectOption('4h');
  await page.reload();
  await expect(page.getByRole('combobox').nth(1)).toHaveValue('4h');
});

test('plein écran : ouverture puis Échap', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: 'Plein écran' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('panneau d\'alertes : clic extérieur et Échap ferment, aria-expanded suit', async ({ page }) => {
  await ready(page);
  const btn = page.getByRole('button', { name: /Alertes/ });
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('dialog', { name: 'Alertes' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await page.mouse.click(5, 400);
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
});

test('infobulle ⓘ accessible au clavier', async ({ page }) => {
  await ready(page);
  const info = page.getByRole('button', { name: /Explication : Funding/ });
  await info.focus();
  await expect(page.getByRole('tooltip').first()).toBeVisible();
});

test('réglages Vegas/Pivots : repliés par défaut, s\'ouvrent', async ({ page }) => {
  await ready(page);
  const toggle = page.getByRole('button', { name: /Paramètres/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

test('mobile : pas de débordement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await ready(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('coupure réseau : bandeau hors ligne puis reprise sans rechargement', async ({ page, context }) => {
  await ready(page);
  const banner = page.getByText('Hors ligne : reprise automatique');
  await expect(banner).toBeHidden();
  await context.setOffline(true);
  await expect(banner).toBeVisible();
  await context.setOffline(false);
  await expect(banner).toBeHidden();
  // la vue se recharge : le biais redevient calculé
  await expect(page.getByRole('status', { name: /Biais du timeframe 1h : (?!calcul)/ })).toBeVisible({ timeout: 15_000 });
});
