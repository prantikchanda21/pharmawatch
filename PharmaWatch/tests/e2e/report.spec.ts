import { test, expect } from '@playwright/test';

test('submit a simulated Dolo report and see it in the dashboard cohort', async ({
  page,
  request,
}) => {
  const beforeResponse = await request.get('/api/trends?simulated=include');
  expect(beforeResponse.ok()).toBeTruthy();
  const before = (await beforeResponse.json()).kpis.reports as number;
  await page.goto('/report');
  const search = page.getByRole('combobox', { name: 'Search for a medicine' });
  await search.fill('dolo650');
  await page
    .getByRole('option', { name: /Dolo 650/i })
    .first()
    .click();
  await expect(page.getByText('Paracetamol', { exact: true })).toBeVisible();
  await page.getByRole('spinbutton', { name: 'Dose', exact: true }).fill('650');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page
    .getByRole('textbox', { name: 'Find a symptom' })
    .fill('chakkar aana');
  await page.getByRole('button', { name: '+ dizziness', exact: true }).click();
  await page
    .getByLabel('When did symptoms start?')
    .fill(new Date().toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('State / union territory').fill('Karnataka');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('This is a simulated demo report.').check();
  await page.getByLabel(/I consent/).check();
  await page.getByRole('button', { name: 'Submit report' }).click();
  await expect(
    page.getByRole('heading', { name: 'Report received' }),
  ).toBeVisible();
  await expect(page.getByText('Dizziness', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open signal dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect
    .poll(
      async () =>
        (await (await request.get('/api/trends?simulated=include')).json()).kpis
          .reports,
    )
    .toBeGreaterThan(before);
});
