/** Sidebar order of the approved Clean & Minimal navigation, for each role. Nothing that used to be reachable may disappear. */
import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './mockApi';

const labels = async (page: Page) => {
  await page.locator('aside nav a').first().waitFor();
  return (await page.locator('aside nav a').allInnerTexts()).map(t => t.trim()).filter(Boolean);
};
const EXPECTED = {
  student: ['Home', '2-Week Courses', 'My exams', 'Interviews', 'Live classes', 'My results', 'Downloads', 'Courses & Plans', 'Payments', 'Credits, Refer & Earn', 'Profile', 'Settings', 'Help & support'],
  teacher: ['Dashboard', 'Live classes', 'Interviews', 'Students', 'Exams', 'Student questions', 'Mentor referrals', 'Profile', 'Settings', 'Help & support'],
  admin: ['Dashboard', 'Student analytics', 'Events and exams', 'Olympiad records', 'Results and ranks', 'Engineering test', 'Special courses', 'Students', 'Teachers', 'Support requests', 'Live classes', 'Interviews', 'Interview schedule', 'Payments', 'Subscriptions', 'Credits and referrals', 'Send notification', 'About page'],
} as const;

for (const role of ['student', 'teacher', 'admin'] as const) {
  test(`${role} sidebar: order, and every entry opens a page that marks itself as current`, async ({ page }) => {
    test.setTimeout(120_000);
    await mockApi(page, role);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/${role}`);
    expect(await labels(page)).toEqual([...EXPECTED[role]]);
    for (const label of EXPECTED[role]) {
      if (label === 'About page') continue; // the public page, outside the app
      const link = page.locator('aside nav').getByRole('link', { name: label, exact: true });
      await link.click();
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('main h1').first()).toBeVisible();
    }
  });
}
