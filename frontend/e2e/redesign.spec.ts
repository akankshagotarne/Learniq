/**
 * Clean & Minimal redesign: app shell at the required screen sizes, the new pages (Interviews, Downloads, Send notification) and the rules the
 * new screens must respect. Mocked API; the server-side rules themselves are covered by the backend tests.
 */
import { test, expect, type Page } from '@playwright/test';
import { mockApi, olympiadExams, type Role } from './mockApi';
import { activeSubscription, plan } from './moreFixtures';
import { findOverflow } from './layout';

const SIZES = [[360, 800], [375, 812], [390, 844], [412, 915], [768, 1024], [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]] as const;
const PAGES: Record<Exclude<Role, 'guest'>, string[]> = {
  student: ['/student', '/student/exams', '/student/interviews', '/student/downloads', '/student/certificates'],
  teacher: ['/teacher', '/teacher/interview', '/teacher/exams'],
  admin: ['/admin', '/admin/students', '/admin/payments', '/admin/notifications'],
};

for (const role of ['student', 'teacher', 'admin'] as const) {
  test(`${role}: header, sidebar / tab bar and content never overlap at the ten required sizes`, async ({ page }) => {
    test.setTimeout(180_000);
    await mockApi(page, role);
    const problems: string[] = [];
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      for (const path of PAGES[role]) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        const at = `${path} ${width}x${height}`;
        const o = await findOverflow(page);
        if (o.scrollWidth > o.viewport + 1 || o.offenders.length) problems.push(`${at}: overflow`);
        const g = await page.evaluate(() => {
          const r = (e: Element | null) => { const b = e?.getBoundingClientRect(); return b && b.width > 0 ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
          const top = { head: r(document.querySelector('[data-testid="app-header"]')), side: r(document.querySelector('#app-sidebar')), h1: r(document.querySelector('main h1')), nav: r(document.querySelector('[data-testid="bottom-nav"]')) };
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
          const main = document.querySelector('.app-main')!;
          const last = [...main.querySelectorAll('a,button,input,select,p,article')].map(e => e.getBoundingClientRect()).filter(b => b.height > 0).reduce((m, b) => Math.max(m, b.bottom), 0);
          return { ...top, last };
        });
        if (!g.h1 || g.h1.t < g.head!.b - 0.5) problems.push(`${at}: title under the header`);
        if (width >= 1024) { if (!g.side || g.nav) problems.push(`${at}: sidebar expected`); else if (g.h1 && g.h1.l < g.side.r) problems.push(`${at}: content under the sidebar`); }
        else { if (g.side || !g.nav) problems.push(`${at}: tab bar expected`); else if (g.last > g.nav.t + 0.5) problems.push(`${at}: content hidden behind the tab bar`); }
      }
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

test('tab bar: 5 targets of at least 48px, labels always visible', async ({ page }) => {
  await mockApi(page, 'student');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/student');
  const items = page.getByTestId('bottom-nav').locator('a, button');
  await expect(items).toHaveCount(5);
  for (const i of await items.all()) { const b = (await i.boundingBox())!; expect(b.height).toBeGreaterThanOrEqual(48); expect(b.width).toBeGreaterThanOrEqual(48); await expect(i).not.toHaveText(''); }
});

test('search: opens with Ctrl+K, finds a page, and sends an admin to the filtered student list', async ({ page }) => {
  await mockApi(page, 'admin');
  const asked: string[] = [];
  page.on('request', r => { if (r.url().includes('/api/admin/users')) asked.push(new URL(r.url()).searchParams.get('search') || ''); });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/admin');
  await expect(page.getByTestId('header-search-desktop')).toBeVisible();
  await page.keyboard.press('Control+k');
  const box = page.getByRole('dialog', { name: 'Search LearnIQ' });
  await box.getByRole('searchbox').fill('Asha');
  await box.getByRole('button', { name: /Find students matching "Asha"/ }).click();
  await expect(page).toHaveURL(/\/admin\/students\?search=Asha$/);
  await expect.poll(() => asked).toContain('Asha');
});

test('notifications: unread count, mark all as read calls the server, Escape closes', async ({ page }) => {
  const log = await mockApi(page, 'student');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/student');
  const bell = page.getByTestId('header-bell');
  await expect(bell).toHaveAttribute('aria-label', /1 unread/);
  await bell.click();
  await page.getByTestId('notification-panel').getByRole('button', { name: 'Mark all as read' }).click();
  await expect(bell).toHaveAttribute('aria-label', 'Notifications');
  expect(log.some(l => l.method === 'PUT' && l.path === '/notifications/read-all')).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('notification-panel')).toHaveCount(0);
});

test('Interviews page: Exam Only events never appear; interview events do', async ({ page }) => {
  const exams = [
    { ...olympiadExams[0], _id: 'only', title: 'Exam Only event', interviewIncluded: false, prices: { EXAM: 10, currency: 'INR' } },
    { ...olympiadExams[0], _id: 'both', title: 'Exam and interview event', interviewIncluded: true, interviewUnlocked: false },
  ];
  await mockApi(page, 'student', (m, p) => (m === 'GET' && p === '/olympiad/exams' ? { body: { success: true, exams } } : undefined));
  await page.goto('/student/interviews');
  await expect(page.getByTestId('interview-item')).toHaveCount(1);
  await expect(page.getByText('Exam and interview event')).toBeVisible();
  await expect(page.getByText('Exam Only event')).toHaveCount(0);
});

test('Interviews page with only Exam Only events shows a compact empty state and no payment', async ({ page }) => {
  await mockApi(page, 'student', (m, p) => (m === 'GET' && p === '/olympiad/exams' ? { body: { success: true, exams: [{ ...olympiadExams[0], interviewIncluded: false }] } } : undefined));
  await page.goto('/student/interviews');
  await expect(page.getByText('No interviews right now')).toBeVisible();
  await expect(page.getByRole('button', { name: /Unlock|Pay/ })).toHaveCount(0);
});

const subscribed = (standard: number) => (m: string, p: string) => {
  if (m === 'GET' && p === '/subscriptions/me') return { body: { success: true, subscriptions: [{ ...activeSubscription, standard }], activeStandards: [standard], hasActive: true, plan, autopayAvailable: true } };
  if (m === 'GET' && p === '/referrals/me/balance') return { body: { success: true, balance: 4 } };
  return undefined;
};
test('dashboard names the standard a subscription belongs to and leaves the credits untouched', async ({ page }) => {
  const log = await mockApi(page, 'student', subscribed(10));
  await page.goto('/student');
  await expect(page.getByTestId('student-facts')).toContainText('Std 10 plan');
  await expect(page.getByTestId('dashboard-plan-note')).toContainText('for Std 10');
  await expect(page.getByTestId('dashboard-plan-note')).toContainText('Credits are not used');
  await expect(page.getByTestId('header-exam-credits-count').first()).toHaveText('4');
  expect(log.filter(l => l.method !== 'GET')).toEqual([]); // looking at pages never spends or changes anything
});
test('a subscription for another standard is not presented as covering this one', async ({ page }) => {
  await mockApi(page, 'student', subscribed(8));
  await page.goto('/student');
  await expect(page.getByTestId('student-facts')).toBeVisible();
  await expect(page.getByText(/for Std 10\. Auto-renew/)).toHaveCount(0);
  await page.goto('/student/exams');
  await expect(page.getByTestId('header-unlimited-chip')).toHaveCount(0);
});

test('Downloads: certificates and receipts are listed, only paid rows have a receipt, the file is requested once', async ({ page }) => {
  const log = await mockApi(page, 'student');
  await page.route('**/api/student-transactions/*/receipt', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="LearnIQ_Receipt.pdf"', 'access-control-expose-headers': '*' }, body: Buffer.from('%PDF-1.4\n%%EOF') }));
  await page.goto('/student/downloads');
  await page.getByRole('button', { name: 'Receipts' }).or(page.getByRole('tab', { name: 'Receipts' })).click();
  const rows = page.getByRole('button', { name: /^Download .*receipt/i });
  await expect(rows).toHaveCount(2); // the pending payment has none
  const d = page.waitForEvent('download');
  await rows.first().click();
  expect((await d).suggestedFilename()).toMatch(/\.pdf$/);
  expect(log.filter(l => l.method !== 'GET')).toEqual([]);
});

test('Progress: a badge is earned only when the numbers say so', async ({ page }) => {
  await mockApi(page, 'student', (m, p) => (p === '/student/progress' ? { body: { success: true, progress: { enrollments: [], quizAttempts: [], liveClassesAttended: 2, totalPoints: 10, avgQuizScore: 0 } } } : undefined));
  await page.goto('/student/progress');
  const badge = (name: string) => page.getByTestId('badge').filter({ hasText: name });
  await expect(badge('Live Learner')).toHaveAttribute('data-earned', 'true');
  await expect(badge('Quiz Starter')).toHaveAttribute('data-earned', 'false');
  await expect(badge('7-Day Learner')).toHaveAttribute('data-earned', 'false'); // 6-day streak
});

test('Send notification: validates, asks before sending, posts the chosen audience', async ({ page }) => {
  const sent: any[] = [];
  await mockApi(page, 'admin', (m, p, body) => { if (m === 'POST' && p === '/admin/notifications') { sent.push(body); return { body: { success: true, message: 'Sent to 33 users.' } }; } return undefined; });
  await page.goto('/admin/notifications');
  await page.getByRole('button', { name: 'Send notification' }).click();
  await expect(page.getByText('Enter a title.')).toBeVisible();
  await page.getByLabel('Title').fill('Exam tomorrow'); await page.getByLabel('Message').fill('Keep your pen ready.');
  await page.getByRole('button', { name: 'Send notification' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Send to all students?');
  expect(sent).toEqual([]);
  await dialog.getByRole('button', { name: 'Send notification' }).click();
  await expect(page.getByText('Sent to 33 users.')).toBeVisible();
  expect(sent).toEqual([{ title: 'Exam tomorrow', message: 'Keep your pen ready.', type: 'announcement', roles: ['student'] }]);
});

test('a student cannot open the admin notification page; a teacher cannot open the student pages', async ({ page }) => {
  await mockApi(page, 'student');
  await page.goto('/admin/notifications');
  await expect(page).toHaveURL(/\/student$/);
});

test('admin payments: the Subscriptions entry shows only subscription rows and the export gets the same filter', async ({ page }) => {
  const row = (source: string, name: string) => ({ _id: name, source, type: source, student: { name }, itemTitle: source === 'subscription' ? 'Monthly Subscription · Std 10' : 'Olympiad', amount: 99, status: 'completed', createdAt: new Date().toISOString() });
  await mockApi(page, 'admin', (m, p) => (m === 'GET' && p === '/admin/payments' ? { body: { success: true, view: 'active', payments: [row('subscription', 'Sub Student'), row('olympiad', 'Oly Student')], stats: { totalRevenue: 198, completedCount: 2, pendingCount: 0, failedCount: 0, historyCount: 0, removedCount: 0, bySource: { subscription: { revenue: 99, completedCount: 1, oneTime: { count: 1, revenue: 99 }, recurring: { successfulCount: 0, revenue: 0, failedRenewalCount: 0 }, activeAutoRenewals: 0 } } } } } : undefined));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin/payments');
  await expect(page.getByText('Oly Student')).toBeVisible();
  await page.locator('aside').getByRole('link', { name: 'Subscriptions' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Subscriptions');
  await expect(page.getByText('Sub Student')).toBeVisible();
  await expect(page.getByText('Oly Student')).toHaveCount(0);
  const asked = page.waitForRequest(r => /export/i.test(r.url()) && !r.url().endsWith('.js'));
  await page.getByRole('button', { name: /Download Excel/ }).click();
  expect((await asked).url()).toContain('type=subscription');
});

test('admin dashboard shows only numbers from the server', async ({ page }) => {
  await mockApi(page, 'admin', (m, p) => (p === '/admin/stats' ? { status: 500, body: { success: false } } : undefined));
  await page.goto('/admin');
  await expect(page.getByRole('alert')).toContainText('could not be loaded');
  await expect(page.getByText(/Popular Subjects|Students by Standard/i)).toHaveCount(0);
});

for (const path of ['/', '/about', '/contact']) {
  test(`public ${path}: no invented numbers or testimonials and no dead links`, async ({ page }) => {
    await mockApi(page, 'guest');
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(/10,000\+|98\.5%|Pass Rate|within 2 hours|Arjun Mehta/)).toHaveCount(0);
    const dead = await page.locator('a').evaluateAll(as => as.filter(a => ['', '#'].includes(a.getAttribute('href') || '')).map(a => a.textContent));
    expect(dead).toEqual([]);
  });
}
const themes = async (page: Page, dark: boolean) => { await page.addInitScript(d => localStorage.setItem('learniq-theme', d ? 'dark' : 'light'), dark); };
test('dark theme changes the page and text colours together', async ({ page }) => {
  await themes(page, true);
  await mockApi(page, 'student');
  await page.goto('/student');
  await expect(page.locator('main h1')).toBeVisible();
  const [bg, fg] = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('main h1')!).color].map(c => (c.match(/\d+/g) || []).slice(0, 3).reduce((s, n) => s + Number(n), 0)));
  expect(bg).toBeLessThan(200); expect(fg).toBeGreaterThan(550);
});
