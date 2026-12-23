# Clean & Minimal redesign: design rules and route inventory

Concept 1 (Clean & Minimal, Android) for every student, teacher and admin page. Frontend only: no backend, database, payment or rule was changed.

## Where things are

| What | File |
| --- | --- |
| Colours (light and dark), text sizes, buttons, badges, rows | `frontend/src/index.css`, `frontend/tailwind.config.js` |
| App shell: header, sidebar, tab bar, More screen, search, notifications | `frontend/src/components/layout/` |
| Menu entries of each role (one list for sidebar, tab bar, More and search) | `frontend/src/components/layout/navigation.ts` |
| Page header, section, rows, empty state, number tiles, tabs, filter panel | `frontend/src/components/ui/page.tsx` |

Brand colours: primary `#2E3A8C`, dark `#1F2861`, accent `#FF6B4A`, success `#1FA97D`, warning `#E7A93B`, background `#F6F7FB`.
Use the colour names (`bg-brand-soft`, `text-text-secondary`, `text-success` ...), never a fixed hex value, so dark mode keeps working.
From 1024px the sidebar is shown; below that the tab bar. `main.app-main` leaves room for both: put page padding on the element inside it.

## Tested pages

"Tested" = opened in Chrome with the mock API (`frontend/e2e`): no JavaScript error, no sideways scrolling, axe WCAG 2.2 A/AA scan without violations at 390px and 1366px (light) and 390px (dark).

| Role | Route | Purpose | Redesigned | Tested |
| --- | --- | --- | --- | --- |
| Public | `/` | Home: what LearnIQ is, one sample question, live classes now | Yes | Yes |
| Public | `/live-sessions` | Live classes (inside the app when signed in) | Yes | Yes |
| Public | `/about` | About LearnIQ, the society and the team | Yes | Yes |
| Public | `/contact` | Phone, email, message form (opens the email app), questions | Yes | Yes |
| Public | `/login` | Log in | Yes | Yes |
| Public | `/register` | Sign up (student or teacher, referral code) | Yes | Yes |
| Public | `/forgot-password` | Ask for a reset link | Yes | Yes |
| Public | `/reset-password/:token` | Set a new password | Yes | Yes |
| Public | `/verify-certificate/:certificateNumber` | Check a certificate | Yes | Yes |
| Public | `*` | Page not found | Yes | Yes |
| Student | `/student` | Home: standard, credits, plan, exams, live classes, results, notifications | Yes | Yes |
| Student | `/student/standard` | Choose the standard | Yes | Yes |
| Student | `/student/exams` | My exams: available, upcoming, completed, expired; unlock and pay | Yes | Yes |
| Student | `/student/exams/:id` | Take a class exam | Yes | Yes |
| Student | `/student/olympiad/:examId` | Olympiad details, rules, start | Yes | Yes |
| Student | `/student/olympiad/:examId/take` | Olympiad exam | Yes | Yes |
| Student | `/student/olympiad/:examId/result` | Olympiad result and review | Yes | Yes |
| Student | `/student/interviews` | NEW. Interviews of events that include one | Yes | Yes |
| Student | `/student/interview-results` | Teacher interview marks and feedback | Yes | Yes |
| Student | `/student/ai-interview/:examId` | AI interview | Yes | Yes |
| Student | `/student/ai-interview/:examId/result` | AI interview result | Yes | Yes |
| Student | `/student/certificates` | Results and certificates | Yes | Yes |
| Student | `/student/leaderboard` | Leaderboard of the own standard | Yes | Yes |
| Student | `/student/progress` | Points, streak, badges | Yes | Yes |
| Student | `/student/downloads` | NEW. Certificates and receipts in one list | Yes | Yes |
| Student | `/student/subscription` | Monthly plan | Yes | Yes |
| Student | `/student/payments` | Payments, credits, receipts | Yes | Yes |
| Student | `/student/refer` | Exam credits and referrals | Yes | Yes |
| Student | `/student/profile` | Profile | Yes | Yes |
| Student | `/student/settings` | Email and password | Yes | Yes |
| Student and teacher | `/help-support` | Support tickets | Yes | Yes |
| Student and teacher | `/live/:code` | Live classroom (join and waiting screens) | Yes | Yes |
| Teacher | `/teacher` | To do, numbers, upcoming classes | Yes | Yes |
| Teacher | `/teacher/live` | Create and manage live classes | Yes | Yes |
| Teacher | `/teacher/interview` | Interview requests and evaluations | Yes | Yes |
| Teacher | `/teacher/students` | Students | Yes | Yes |
| Teacher | `/teacher/exams` | Exams | Yes | Yes |
| Teacher | `/teacher/exams/new` | Create an exam | Yes | Yes |
| Teacher | `/teacher/exams/:id/edit` | Edit an exam | Yes | Yes |
| Teacher | `/teacher/exams/:id/results` | Results of an exam | Yes | Yes |
| Teacher | `/teacher/doubts` | Student questions | Yes | Yes |
| Teacher | `/teacher/referrals` | Mentor referrals | Yes | Yes |
| Teacher | `/teacher/profile` | Profile | Yes | Yes |
| Admin | `/admin` | Dashboard: totals, approvals, revenue, events, new students | Yes | Yes |
| Admin | `/admin/students` | Students | Yes | Yes |
| Admin | `/admin/students/:id` | Student profile and actions | Yes | Yes |
| Admin | `/admin/teachers` | Teachers and approvals | Yes | Yes |
| Admin | `/admin/teachers/:id` | Teacher profile | Yes | Yes |
| Admin | `/admin/support` | Support inbox | Yes | Yes |
| Admin | `/admin/support/:id` | One support ticket | Yes | Yes |
| Admin | `/admin/olympiad/exam-management` | Events and exams | Yes | Yes |
| Admin | `/admin/olympiad` | Olympiad records and payments, certificates | Yes | Yes |
| Admin | `/admin/olympiad/results` | Results and ranks | Yes | Yes |
| Admin | `/admin/olympiad/analytics` | Student analytics | Yes | Yes |
| Admin | `/admin/engineering` | Engineering mock test | Yes | Yes |
| Admin | `/admin/live` | Live classes | Yes | Yes |
| Admin | `/admin/interviews` | Interviews | Yes | Yes |
| Admin | `/admin/interview-schedule` | Interview schedule and reminders | Yes | Yes |
| Admin | `/admin/payments` | Payments; `?type=subscription` is the Subscriptions entry | Yes | Yes |
| Admin | `/admin/refer-earn` | Credits and referrals | Yes | Yes |
| Admin | `/admin/notifications` | NEW. Send a notification | Yes | Yes |

## Pages checked in other ways

| Role | Route | Purpose | Redesigned | Checked by |
| --- | --- | --- | --- | --- |
| Student | /student/subscription/success, /failed | Payment result of the plan | Restyled | Build and type check |
| Student | /student/interview/:interviewId | Interview room | Restyled around the call; call screen unchanged | Existing interview specs |
| Teacher | /teacher/interview/:interviewId | Interview room and evaluation form | Restyled around the call; call screen unchanged | Existing interview specs |
| Teacher | /teacher/olympiad/:id/attempts | Olympiad attempts of a class | Restyled | Build and type check |
| Teacher | /teacher/settings | Email and password | Restyled | Overflow at 390px |
| Admin | /admin/live/:code, /meeting | Moderation console and live meeting | Shell only; meeting screen unchanged | Existing live specs |
| Public | /verify-email-change/:token, /pending-approval | Small status pages | Restyled | Existing profile spec / build |
| All | Course pages (/courses, /student/my-courses, /teacher/courses, /admin/courses, /payment, lecture player) | Switched off by `COURSES_ENABLED = false` | Colours only | Build and type check |
