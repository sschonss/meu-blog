import { test, expect } from './fixtures';

const TALK = 'Design for Failure: Building Systems That Expect the Unexpected';

for (const path of ['/feedback/', '/pt-br/feedback/']) {
  test(`feedback ${path} preselects and submits the manual Conf42 event`, async ({ page, consoleErrors }) => {
    let submitted: URLSearchParams | undefined;
    // Intercept the submission: never send test feedback to the real Google Form.
    await page.route('https://docs.google.com/forms/**', async (route) => {
      submitted = new URLSearchParams(route.request().postData() ?? '');
      await route.fulfill({ status: 200, body: '' });
    });

    await page.goto(path);
    const form = page.locator('form.feedback-form');
    await expect(form.locator('select[name=event] option[value="Conf42 DevOps 2027"]')).toHaveCount(1);

    await page.goto(`${path}?t=187694&e=conf42-devops-2027`);
    await expect(form.locator('select[name=talk]')).toHaveValue(TALK);
    await expect(form.locator('select[name=event]')).toHaveValue('Conf42 DevOps 2027');

    await form.locator('label[for=star-5]').click();
    await form.locator('button[type=submit]').click();
    await expect(page.locator('.feedback-thanks')).toBeVisible();
    expect(submitted?.get('entry.1014736643')).toBe(TALK);
    expect(submitted?.get('entry.97282208')).toBe('Conf42 DevOps 2027');
    expect(submitted?.get('entry.1991191711')).toBe('5');

    // Existing QR codes with numeric Sessionize ids keep working.
    await page.goto(`${path}?t=187694&e=1019926`);
    await expect(form.locator('select[name=talk]')).toHaveValue(TALK);
    await expect(form.locator('select[name=event]')).toHaveValue('PHP Conference Brasil 2026');
    expect(consoleErrors, 'erros no console').toEqual([]);
  });
}
