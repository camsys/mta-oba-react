import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';

test.use({ recording: 'favorites' });

const searchBox = (page: Page) => page.getByRole('textbox', { name: 'Route, intersection, or stop' });
const toggleFavorite = (page: Page) => page.getByRole('button', { name: 'Toggle favorites status for' });
const openFavorites = (page: Page) => page.getByRole('button', { name: 'Favorites', exact: true }).click();
const b44Favorite = (page: Page) =>
  page
    .getByRole('heading', { name: 'Favorites:' })
    .locator('xpath=following-sibling::div[1]')
    .getByRole('button', { name: /^B44 Sheepshead Bay -/ });

const cookieNames = async (page: Page) =>
  (await page.context().cookies()).map((cookie) => cookie.name).sort();
const storedIds = (page: Page) =>
  page.evaluate(() =>
    (JSON.parse(localStorage.getItem('mta-oba.favorites.v1') ?? '[]') as { datumId: { id: string } }[]).map(
      (favorite) => favorite.datumId.id,
    ),
  );

const b44AsSavedBefore1_0_3 =
  '{%22favorites%22:[{%22color%22:%22B933AD%22%2C%22routeId%22:{%22agency%22:%22MTA%20NYCT%22%2C%22id%22:%22B44%22}' +
  '%2C%22routeTitle%22:%22B44%20Sheepshead%20Bay%20-%20Williamsburg%22%2C%22description%22:%22via%20Nostrand%20Av%22' +
  '%2C%22datumId%22:{%22agency%22:%22MTA%20NYCT%22%2C%22id%22:%22B44%22}' +
  '%2C%22datumName%22:%22B44%20Sheepshead%20Bay%20-%20Williamsburg%22}]}';

test('adding and removing a favorite updates browser storage', async ({ page }) => {
  await page.goto('/?search=View+Favorites');
  await page.getByRole('button', { name: 'clear search button' }).click();
  await searchBox(page).fill('b44');
  await expect(page.getByRole('option', { name: 'B44', exact: true })).toBeVisible();
  await searchBox(page).press('ArrowDown');
  await searchBox(page).press('Enter');
  await toggleFavorite(page).click();
  await openFavorites(page);
  await expect(b44Favorite(page)).toBeVisible();
  expect(await storedIds(page)).toEqual(['B44']);
  expect(await cookieNames(page)).toEqual([]);

  await b44Favorite(page).click();
  await toggleFavorite(page).click();
  await openFavorites(page);
  await expect(b44Favorite(page)).toHaveCount(0);
  expect(await storedIds(page)).toEqual([]);
  expect(await cookieNames(page)).toEqual([]);
});

test('favorites saved before 1.0.3 still load', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'favorites', value: b44AsSavedBefore1_0_3, url: baseURL! }]);
  await page.goto('/?search=View+Favorites');
  await expect(b44Favorite(page)).toBeVisible();
  expect(await storedIds(page)).toEqual(['B44']);
  expect(await cookieNames(page)).toEqual([]);
});

const route = (id: string, color: string, title: string, description: string) => ({
  color,
  routeId: { agency: 'MTA NYCT', id },
  routeTitle: title,
  description,
  datumId: { agency: 'MTA NYCT', id },
  datumName: title,
});
const leeAvRossSt = {
  name: 'LEE AV/ROSS ST',
  longLat: [40.705599, -73.9599],
  id: { agency: 'MTA', id: '303511' },
  stopDirection: 'SE',
  datumId: { agency: 'MTA', id: '303511' },
  datumName: 'LEE AV/ROSS ST',
};
const threeFavoritesAsSavedBefore1_0_3 = encodeURIComponent(
  JSON.stringify({
    favorites: [
      route('B44', 'B933AD', 'B44 Sheepshead Bay - Williamsburg', 'via Nostrand Av'),
      leeAvRossSt,
      route('B63', '006CB7', 'B63 Bay Ridge - Cobble Hill', 'via 5th Av / Atlantic Av'),
    ],
  }),
);
const favoriteTitles = (page: Page) =>
  page
    .getByRole('heading', { name: 'Favorites:' })
    .locator('xpath=following-sibling::div[1]')
    .getByRole('heading', { level: 3 });

const b44 = 'B44 Sheepshead Bay - Williamsburg';
const b63 = 'B63 Bay Ridge - Cobble Hill';
const reorderButton = (page: Page) => page.getByRole('button', { name: 'Reorder favorites' });
const move = (page: Page, name: string, direction: 'up' | 'down') =>
  page.getByRole('button', { name: `Move ${name} ${direction} in favorites` });

test('the order of favorites', async ({ page, baseURL, checkpoint }) => {
  await page.context().addCookies([{ name: 'favorites', value: threeFavoritesAsSavedBefore1_0_3, url: baseURL! }]);
  await page.goto('/?search=View+Favorites');
  await expect(favoriteTitles(page)).toHaveText([/^B44 /, 'LEE AV/ROSS ST', /^B63 /]);
  await checkpoint('three-favorites');
  await expect(move(page, b44, 'up')).toHaveCount(0);
  await expect(reorderButton(page)).toHaveAttribute('aria-pressed', 'false');

  await reorderButton(page).click();
  await expect(reorderButton(page)).toHaveAttribute('aria-pressed', 'true');
  await checkpoint('sorting');
  await move(page, b44, 'up').click();
  await move(page, b63, 'down').click();
  await expect(favoriteTitles(page)).toHaveText([/^B44 /, 'LEE AV/ROSS ST', /^B63 /]);
  expect(await storedIds(page)).toEqual(['B44', '303511', 'B63']);

  await move(page, 'LEE AV/ROSS ST', 'up').click();
  await expect(favoriteTitles(page)).toHaveText(['LEE AV/ROSS ST', /^B44 /, /^B63 /]);
  await move(page, b44, 'down').click();
  await expect(favoriteTitles(page)).toHaveText(['LEE AV/ROSS ST', /^B63 /, /^B44 /]);
  expect(await storedIds(page)).toEqual(['303511', 'B63', 'B44']);
  expect(await cookieNames(page)).toEqual([]);

  await reorderButton(page).click();
  await expect(reorderButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(move(page, b63, 'up')).toHaveCount(0);

  await page.reload();
  await expect(favoriteTitles(page)).toHaveText(['LEE AV/ROSS ST', /^B63 /, /^B44 /]);
  await expect(move(page, b63, 'up')).toHaveCount(0);
});

test('favorites saved in cookies from 1.0.3 on still load', async ({ page, baseURL }) => {
  await page.context().addCookies([
    { name: 'favoritesIds', value: encodeURIComponent('B63,303511'), url: baseURL! },
    {
      name: 'B63',
      value: encodeURIComponent(JSON.stringify(route('B63', '006CB7', b63, 'via 5th Av / Atlantic Av'))),
      url: baseURL!,
    },
    { name: '303511', value: encodeURIComponent(JSON.stringify(leeAvRossSt)), url: baseURL! },
  ]);
  await page.goto('/?search=View+Favorites');
  await expect(favoriteTitles(page)).toHaveText([/^B63 /, 'LEE AV/ROSS ST']);
  expect(await storedIds(page)).toEqual(['B63', '303511']);
  expect(await cookieNames(page)).toEqual([]);

  await page.reload();
  await expect(favoriteTitles(page)).toHaveText([/^B63 /, 'LEE AV/ROSS ST']);
});

test('favorites changed in another tab show up', async ({ page, baseURL }) => {
  await page.goto('/?search=View+Favorites');
  await expect(page.getByText('No favorites found.')).toBeVisible();

  const otherTab = await page.context().newPage();
  await otherTab.goto(new URL('/version.json', baseURL).href);
  await otherTab.evaluate(
    (favorites) => localStorage.setItem('mta-oba.favorites.v1', JSON.stringify(favorites)),
    [route('B44', 'B933AD', b44, 'via Nostrand Av'), leeAvRossSt],
  );
  await expect(favoriteTitles(page)).toHaveText([/^B44 /, 'LEE AV/ROSS ST']);
});
