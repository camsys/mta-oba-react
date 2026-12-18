import { expect, test } from './support/fixtures';

test.use({ recording: 'search-ampersand' });

test('suggestions are asked for with the whole search term, & included', async ({ page }) => {
  await page.goto('/');
  const suggestions = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/autocomplete');
  await page.getByRole('textbox', { name: 'Route, intersection, or stop' }).fill('8 av & w 42');
  const term = new URL((await suggestions).url()).searchParams.get('term');
  expect(term).toBe('8 av & w 42');
});
