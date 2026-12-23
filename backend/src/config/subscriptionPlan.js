/**
 * The ONE place the Monthly Subscription is priced. Everything is in paise and lives on the server: the browser never sends,
 * and the server never trusts, an amount.
 */
const PLAN = Object.freeze({
  code: 'monthly',
  name: 'Monthly Subscription',
  mrpPaise: 12000,        // Rs 120
  amountPaise: 9900,      // Rs 99
  currency: 'INR',
  validityDays: 30,
  features: Object.freeze([
    'Unlimited exams for 30 days',
    'Unlimited interviews',
    'All Olympiad & practice tests of your standard',
  ]),
});

/**
 * Is the plan on SALE? Closed since 23 Dec 2026 (LearnIQ stopped selling the Rs 99 plan): no new purchase, no manual renewal and no new
 * auto-renew mandate. Plans already bought keep working until they end, an auto-renew that is already on keeps working and can still be
 * turned off, and payments started before the switch are still verified. SUBSCRIPTION_SALES_OPEN=true reopens sales.
 */
const salesOpen = (env = process.env) => String(env.SUBSCRIPTION_SALES_OPEN || '').trim().toLowerCase() === 'true';

const discountPaise = () => PLAN.mrpPaise - PLAN.amountPaise;
const discountPercent = () => Math.floor((discountPaise() / PLAN.mrpPaise) * 100); // 17 (17.5 is shown as the advertised 17% OFF)

/** Public view for GET /api/subscriptions/plans (rupee values for display, paise for exactness). */
const publicPlan = () => ({
  code: PLAN.code, name: PLAN.name, currency: PLAN.currency, validityDays: PLAN.validityDays,
  mrpPaise: PLAN.mrpPaise, pricePaise: PLAN.amountPaise, discountPaise: discountPaise(), discountPercent: discountPercent(),
  mrp: PLAN.mrpPaise / 100, price: PLAN.amountPaise / 100, discount: discountPaise() / 100,
  features: [...PLAN.features],
  salesOpen: salesOpen(),
});

module.exports = { PLAN, discountPaise, discountPercent, publicPlan, salesOpen };
