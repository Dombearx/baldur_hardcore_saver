import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { writeFakeSave } from '../tests/helpers.js';
import { storyRoot } from './sandbox.js';

const livePath = path.join(storyRoot, 'Honour Mode', 'Honour Mode.lsv');

test('pokazuje zapisy gry i kopię zrobioną przy starcie', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'BG3 Honor Saver' })).toBeVisible();
  await expect(page.getByTestId('slot-item')).toHaveCount(2);
  await expect(page.getByText('Obserwuję zapisy')).toBeVisible();

  // Zapis Honour Mode zostaje zarchiwizowany od razu po starcie aplikacji.
  await expect(page.getByTestId('backup-card')).toHaveCount(1);
  await expect(page.getByTestId('backup-card').first().getByText('automatyczna')).toBeVisible();
});

test('serwuje zrzut ekranu w karcie kopii', async ({ page }) => {
  await page.goto('/');

  const image = page.getByTestId('backup-card').first().locator('img');
  await expect(image).toBeVisible();
  const loaded = await image.evaluate((element) => (element as HTMLImageElement).naturalWidth > 0);
  expect(loaded).toBe(true);
});

test('robi kopię na żądanie po zmianie zapisu w grze', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('backup-card')).toHaveCount(1);

  await writeFakeSave(storyRoot, 'Honour Mode', { content: 'akt-2' });

  await page
    .getByTestId('slot-item')
    .filter({ hasText: 'Honour Mode' })
    .getByRole('button', { name: 'Kopia teraz' })
    .click();

  await expect(page.getByTestId('backup-card')).toHaveCount(2);
});

test('wczytuje wybraną kopię i podmienia zapis gry', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('backup-card')).toHaveCount(2);
  expect(await fs.readFile(livePath, 'utf8')).toBe('akt-2');

  // Najstarsza karta to stan początkowy - do niego wracamy.
  await page.getByTestId('backup-card').last().getByRole('button', { name: 'Wczytaj' }).click();
  await expect(page.getByTestId('restore-dialog')).toBeVisible();
  await expect(page.getByText('Tryb Honour ma tylko jeden slot')).toBeVisible();
  await page.getByTestId('confirm-restore').click();

  await expect(page.getByTestId('restore-dialog')).toBeHidden();
  await expect
    .poll(async () => fs.readFile(livePath, 'utf8'), { timeout: 10_000 })
    .toBe('stan-poczatkowy');

  // Stan sprzed wczytania trafia do archiwum jako osobna kopia.
  await expect(page.getByText('sprzed wczytania')).toBeVisible();
});

test('pozwala zmienić ustawienia z poziomu UI', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'Ustawienia' }).click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();

  await page.getByLabel('Ile kopii trzymać na zapis (0 = bez limitu, przypięte zawsze zostają)').fill('7');
  await page.getByRole('button', { name: 'Zapisz' }).click();

  await expect(page.getByTestId('settings-dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Ustawienia' }).click();
  await expect(
    page.getByLabel('Ile kopii trzymać na zapis (0 = bez limitu, przypięte zawsze zostają)'),
  ).toHaveValue('7');
});
