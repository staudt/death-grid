import { expect, test } from '@playwright/test';

test('inspect a shared door from both sides and find its texture', async ({ page }) => {
  await page.goto('/tools/editor.html');
  await expect(page.locator('h1')).toHaveText('Cell 16, 12');
  await page.getByLabel('Level', { exact: true }).selectOption('testbed');
  await expect(page.locator('#play')).toHaveAttribute('href', '/?level=testbed');
  const grid = page.locator('#grid');
  for (let i = 0; i < 4; i++) await grid.press('ArrowDown');
  const details = page.locator('#details');
  await expect(details).toContainText('West edge');
  await expect(details).toContainText('door_safe');
  await grid.press('ArrowLeft');
  await expect(details).toContainText('East edge');
  await expect(details).toContainText('door_safe');
  await page.getByText('Catalog', { exact: true }).click();
  await page.getByLabel('Filter catalog').fill('door_safe');
  await expect(page.locator('#results img')).toHaveCount(1);
});

test('select the same map cell after panning and zooming', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await expect(page.locator('h1')).toHaveText('Cell 7, 6');
  await page.getByText('Elevations').click();
  const grid = page.locator('#grid');
  const box = (await grid.boundingBox())!;
  const x = Math.floor(box.x + box.width / 2) + 6;
  const y = Math.floor(box.y + box.height / 2) + 6;
  await page.mouse.click(x, y);
  await expect(page.locator('h1')).toHaveText('Cell 8, 6');
  const fit = await page.locator('#percent').textContent();
  await page.mouse.wheel(0, -100);
  await expect(page.locator('#percent')).not.toHaveText(fit!);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 45, { steps: 4 });
  await page.mouse.up();
  await grid.press('ArrowRight');
  await page.mouse.click(x + 90, y + 45);
  await expect(page.locator('h1')).toHaveText('Cell 8, 6');
  await page.getByRole('button', { name: 'Fit' }).click();
  await expect(page.locator('#percent')).toHaveText(fit!);
});
