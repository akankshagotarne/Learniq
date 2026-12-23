# January 2027 Special Courses (2-Week Courses)

Two independent, one-time, fixed-duration courses for Std 1 to 9. They are **not** part of the ₹99 Monthly Subscription: no recurring payment, no auto-renew, no exam credits, no exam or interview purchase.

| Course | Price | Registration (IST) | Course dates |
|---|---|---|---|
| Introduction to Space and Astronauts | ₹29 (MRP ₹49, "NEW YEAR OFFER", you save ₹20) | 23 Dec 2026 00:00 → 3 Jan 2027 23:59:59 | 4 – 17 Jan 2027 |
| Artificial Intelligence and AI Tools | ₹49 (no discount) | 23 Dec 2026 00:00 → 17 Jan 2027 23:59:59 | 18 – 31 Jan 2027 |

Each course: 6 live lectures, 2 tests (Sundays), 1 one-to-one interview (last day), live at 7:30 PM IST, a dedicated WhatsApp group.

## Groups (inclusive ranges)

| Group | Standards | Live classes |
|---|---|---|
| A | Std 1, 2, 3, 4 | Mon, Wed, Fri · 7:30 PM IST |
| B | Std 5, 6, 7, 8, 9 | Tue, Thu, Sat · 7:30 PM IST |

The group is decided **on the server** from the student's registered standard (`User.currentStandard`) when the order is created, and is stored on the order and the enrolment. Std 10, "Others" and a missing standard cannot enrol. An administrator can correct the standard of an enrolment (Admin › Special courses › Correct standard); the group follows it.

| Course | Group A lectures | Group B lectures | Tests |
|---|---|---|---|
| Space | 4, 6, 8, 11, 13, 15 Jan | 5, 7, 9, 12, 14, 16 Jan | 10 Jan, 17 Jan (+ interview) |
| AI | 18, 20, 22, 25, 27, 29 Jan | 19, 21, 23, 26, 28, 30 Jan | 24 Jan, 31 Jan (+ interview) |

## Where things live

| | |
|---|---|
| Course definitions (price in paise, dates, timetable, group names) | `backend/src/config/specialCourses.js` |
| Models | `backend/src/models/SpecialCourse.js` (payment, enrolment, admin setting, notice) |
| Service | `backend/src/services/specialCourseService.js` |
| API | `/api/special-courses` (`/api/courses` is the older, separate Course feature) |
| Webhook | the shared Razorpay webhook `/api/payments/razorpay/webhook` (`olympiadController.razorpayWebhook`) |
| Student pages | `/special-courses` (public listing), `/student/special-courses`, `/student/special-courses/order/:orderId`, `/student/special-courses/enrollments/:id` |
| Admin page | `/admin/special-courses` |
| Tests | `backend/src/tests/specialCourses.test.js` (`npm run test:specialcourses`) |

### API

| Method | Path | Who |
|---|---|---|
| GET | `/api/special-courses` | anyone (a signed-in student also gets their eligibility / enrolment) |
| GET | `/api/special-courses/:courseId` | anyone |
| POST | `/api/special-courses/order` `{ courseId }` | student |
| POST | `/api/special-courses/verify` `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }` | student (owner of the order) |
| GET | `/api/special-courses/orders/:orderId/status` | student (owner) — reconciles with Razorpay if still pending |
| GET | `/api/special-courses/my-enrollments` | student |
| GET | `/api/special-courses/enrollments/:id` | student (owner) |
| GET | `/api/special-courses/enrollments/:id/group-link` | student (owner, active enrolment, verified payment, matching group) |
| GET | `/api/special-courses/admin/summary` | admin |
| GET | `/api/special-courses/admin/report?view=enrollments\|payments&course&standard&group&status&search&from&to&page&limit` | admin |
| PATCH | `/api/special-courses/admin/courses/:courseId` | admin |
| PATCH | `/api/special-courses/admin/enrollments/:id/standard` | admin |
| POST | `/api/special-courses/admin/payments/:id/refunded` | admin |
| GET | `/api/admin/exports/special-course-enrollments` / `special-course-payments` `?format=pdf\|xlsx` | admin |

## WhatsApp invitation links

The links are **not in the repository** (it is public). They are server settings:

```
SPECIAL_COURSE_SPACE_GROUP_A_URL   SPECIAL_COURSE_SPACE_GROUP_B_URL
SPECIAL_COURSE_AI_GROUP_A_URL      SPECIAL_COURSE_AI_GROUP_B_URL
```

An administrator can replace any of them from Admin › Special courses › Edit (validated: `https://chat.whatsapp.com/...`); clearing the box goes back to the server setting.

A link is returned only by `GET /enrollments/:id/group-link`, and only to the authenticated student who owns an **active** enrolment whose payment is **verified**, for the group of the enrolment's standard. It is never part of a listing, a course page, an unpaid page, an order or verify response, a notification, or a log line (`Cache-Control: private, no-store`, `X-Robots-Tag: noindex`). A test (`C6`) fails if the real links appear anywhere in the repository (compared by SHA-256, so the test does not contain them either).

The Google Meet link for each class is posted **by the teacher in the WhatsApp group** about 30 minutes before class (around 7:00 PM IST). LearnIQ does not send class links automatically.

## Payments

One-time Razorpay **Orders** (never the Subscriptions API), on the same Razorpay account and webhook as the rest of LearnIQ.

- The browser sends only `courseId`. Amount, currency, standard and group are written by the server; a client amount / standard / group is ignored.
- `verify` checks the HMAC signature (`order_id|payment_id`, constant-time), then fetches the payment from Razorpay: it must belong to this order, be for exactly the stored amount and currency, and be captured (an authorised payment is captured by the server).
- A payment is claimed by one atomic update of its order row (`created|failed → paid`), and the enrolment has a unique `(student, course)` index, so duplicate clicks, Checkout callbacks, retried webhooks and the reconcile call can never create two enrolments, two receipts or repeated notifications.
- Already enrolled → `409 "You are already enrolled in this course."`. A second click while an order is open re-uses it. A separate second payment for an owned course is marked **refund due** (`ALREADY_ENROLLED`), never a second enrolment.
- A failed or abandoned payment can be retried (new order). Failed, pending and refund-due payments never count as revenue.
- If the Checkout callback is lost, the order page polls `orders/:orderId/status`, which asks Razorpay for the order's payments (reconcile).

### Deadlines and the late-payment rule

Registration is checked on the server (Asia/Kolkata) when the courses are listed, when an order is created, and whenever a payment is confirmed (checkout, webhook, reconcile).

- An order can only be **created** while registration is open.
- It may be paid for **30 minutes** (`ORDER_VALIDITY_MINUTES`); Checkout closes itself at that moment (Razorpay `timeout`).
- A payment is honoured when Razorpay says it was **made** (`payment.created_at`) before registration closed **or** before its order expired. A delayed webhook is judged by when the payment was made, not when the webhook arrived.
- A payment made later never enrols. If it is only authorised, it is **not captured** (the bank releases it). If it was captured, it is marked **refund due** (`LATE_PAYMENT`); the administrator refunds it in the Razorpay dashboard and then clicks *Mark refunded*.

### Payments & Transactions

Rows have type `SPECIAL_COURSE_PAYMENT` ("Special Course Purchase"), id `spc_<id>`, with course name, transaction id, Razorpay payment id, amount, status, date and enrolment status. A verified payment has a PDF receipt (`LIQ-SC-YYYY-NNNNNN`). Existing records are untouched.

## Notifications

In-app notifications (existing `Notification` model), each sent at most once (`SpecialCourseNotice` unique key):
payment successful, enrolment confirmed, "join your WhatsApp group (mandatory)", course starting (day before the first class), class today (each lecture day, 10:00 AM – 7:30 PM IST), test today (Sunday), final day (Test 2 + interview). A reminder whose window has passed is not sent late. The reminder worker runs every 5 minutes in the backend process.

## Admin

Admin › Special courses shows, per course: fee, dates, registration state, enrolments (per group), verified revenue, pending / failed / refund-due counts, missing group links. **Edit** changes availability, description, price / MRP / offer label, registration window (IST; a closing time without seconds means the end of that minute), course / lecture / test / interview dates, and group links. All changes are validated on the server and only affect new orders. The report (enrolments or payments) is filtered and paged on the server and exported to PDF / Excel with the same filters.

## Testing

`npm run test:specialcourses` runs against the in-memory database with a **stubbed Razorpay** (mocked: no real test-mode or live payment is made). It covers configuration, all eight Std 1 / 4 / 5 / 9 × course group mappings, IST registration boundaries, the late-payment rule, delayed webhooks, signature / amount / ownership checks, idempotency under concurrent verify + webhook + reconcile, access control for the group link, admin validation and reports, Payments & Transactions rows and receipts, reminders, the unchanged ₹99 subscription, and that no invitation link reaches the logs or the repository.

A real end-to-end payment needs Razorpay **test** keys on a non-production environment; production uses live keys and must not be used for test payments.
