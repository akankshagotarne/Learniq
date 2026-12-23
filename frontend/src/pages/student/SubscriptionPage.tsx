import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import Sidebar from '../../components/layout/Sidebar';
import { useAuth } from '../../context/AuthContext';
import { isNumberedStandard } from '../../constants/standards';
import { useSubscriptions, refreshSubscriptions } from '../../hooks/useSubscriptions';
import { subscriptionsApi, SubscriptionView } from '../../services/subscriptions';
import { transactionsApi } from '../../services/studentTransactions';
import { istDate } from '../../utils/subscriptionFormat';
import { useSubscriptionCheckout } from '../../components/subscription/useSubscriptionCheckout';
import { ChooseStandardSheet, ReviewPaySheet, ConfirmOffDialog, MySubscriptionCard, PriceLine, Tick } from '../../components/subscription/SubscriptionParts';
import SpecialCourseMiniCards from '../../components/specialCourses/SpecialCourseMiniCards';

type Step = { kind: 'none' } | { kind: 'choose' } | { kind: 'review'; standard: number; renewing: boolean };

const SubscriptionPage: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const { data, status, error, refresh } = useSubscriptions(true);
  const { start, enableAutoRenew, busy } = useSubscriptionCheckout();
  const [step, setStep] = useState<Step>({ kind: 'none' });
  const [offFor, setOffFor] = useState<SubscriptionView | null>(null);
  const [offBusy, setOffBusy] = useState(false);

  const current = isNumberedStandard(user?.currentStandard) ? (user!.currentStandard as number) : null;
  const plan = data?.plan;
  // the Rs 99 plan is no longer sold: only plans already bought (and still running) are shown, with no Buy / Renew
  const onSale = plan?.salesOpen !== false;
  const subs = (data?.subscriptions || []).filter((s) => onSale || s.status === 'active');
  useEffect(() => { document.title = 'Courses & Plans · LearnIQ'; }, []);

  const openBuy = useCallback((std?: number) => {
    if (!onSale) return;
    if (std) setStep({ kind: 'review', standard: std, renewing: subs.some((s) => s.standard === std && s.status === 'active') });
    else setStep({ kind: 'choose' });
  }, [subs, onSale]);

  const onToggle = async (sub: SubscriptionView, on: boolean) => {
    if (!on) { setOffFor(sub); return; }
    await enableAutoRenew(sub);
  };
  const confirmOff = async () => {
    if (!offFor) return;
    setOffBusy(true);
    try {
      const r = await subscriptionsApi.setAutoRenew(offFor.id, false);
      await refreshSubscriptions(true);
      toast.success(`Auto-renew is OFF. Your subscription remains active until ${istDate(r.subscription.validTill)}.`);
      setOffFor(null);
    } catch (e: any) { toast.error(e?.message || 'Could not turn off auto-renew. Please try again.'); }
    finally { setOffBusy(false); }
  };
  const details = async (sub: SubscriptionView) => {
    if (!sub.latestPayment) return;
    try { await transactionsApi.receipt(sub.latestPayment.id); toast.success('Invoice downloaded.'); } catch (e: any) { toast.error(e?.message || 'Could not download the invoice.'); }
  };

  const hasActive = subs.some((s) => s.status === 'active');
  const retry = (location.state as { retry?: number } | null)?.retry;
  useEffect(() => {
    if (typeof retry === 'number' && data && data.plan.salesOpen !== false) { setStep({ kind: 'review', standard: retry, renewing: data.subscriptions.some((s) => s.standard === retry && s.status === 'active') }); window.history.replaceState({}, ''); }
  }, [retry, data]);

  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 sm:p-6 lg:p-8 max-w-3xl mx-auto space-y-6" data-testid="subscription-page">
          <header>
            <h1 className="page-title">Courses &amp; Plans</h1>
            <p className="text-sm text-text-secondary mt-1">{onSale ? 'Unlimited exams and interviews for one standard, one simple price.' : 'Two-week live courses for Std 1 to 9, with a one-time payment.'}</p>
          </header>

          {/* January 2027 2-Week Courses (one-time purchases): first when the monthly plan is no longer sold */}
          {!onSale && <SpecialCourseMiniCards note="One-time payment · no auto-renew. 6 live lectures, 2 tests and 1 one-to-one interview, live at 7:30 PM IST." />}

          {status === 'loading' && !data && <div className="flex justify-center py-16" role="status" aria-label="Loading"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>}
          {status === 'error' && !data && onSale && (
            <div className="rounded-2xl border border-danger/40 bg-red-500/5 p-4 text-sm flex items-start gap-2" role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 text-danger" aria-hidden /><div><p className="text-text-primary">{error || 'Could not load your subscription.'}</p><button type="button" onClick={() => void refresh()} className="mt-1 font-semibold text-primary hover:underline">Try again</button></div>
            </div>
          )}

          {data && plan && (
            <>
              {subs.length > 0 && (
                <section aria-label="My Subscription" className="space-y-3" data-testid="my-subscriptions">
                  <h2 className="font-heading font-bold text-text-primary">My Subscription</h2>
                  {!onSale && <p className="text-sm text-text-secondary" data-testid="sub-no-longer-sold">The Monthly Subscription is no longer sold. Your plan stays active until the date below{subs.some((s) => s.autoRenew) ? '; you can still turn auto-renew off' : ''}.</p>}
                  {subs.map((s) => <MySubscriptionCard key={s.id} sub={s} plan={plan} autopayAvailable={data.autopayAvailable} busy={busy || offBusy} onRenew={(std) => openBuy(std)} onToggle={onToggle} onDetails={details} />)}
                </section>
              )}

              {onSale && <section aria-label="Plans" className="grid gap-4 sm:grid-cols-2">
                <div className="relative rounded-2xl border-2 border-primary bg-surface p-5" data-testid="plan-monthly">
                  <span className="bg-brand-primary text-white absolute -top-3 left-4 inline-flex items-center whitespace-nowrap rounded-full text-xs font-bold px-3 py-1">Most Popular</span>
                  <h3 className="font-heading font-bold text-lg text-text-primary mt-1">{plan.name}</h3>
                  <div className="mt-2"><PriceLine plan={plan} /></div>
                  <ul className="mt-3 space-y-1.5">{plan.features.map((f) => <Tick key={f}>{f}</Tick>)}</ul>
                  <button type="button" onClick={() => openBuy()} data-testid="choose-plan" className="btn-primary w-full mt-4 py-3 rounded-xl text-sm font-semibold">Choose Plan</button>
                </div>
                <div className="rounded-2xl border border-border-subtle bg-surface p-5" data-testid="plan-free">
                  <div className="flex items-center justify-between"><h3 className="font-heading font-bold text-lg text-text-primary">Free Plan</h3><span className="rounded-full bg-emerald-500/15 text-success dark:text-success text-xs font-semibold px-2.5 py-0.5">{hasActive ? 'Other standards' : 'Current'}</span></div>
                  <p className="font-heading font-extrabold text-3xl text-text-primary mt-2">₹0</p>
                  <ul className="mt-3 space-y-1.5">
                    <Tick>Pay per exam or use your exam credits</Tick>
                    <Tick>Free exams stay free</Tick>
                    <Tick>Practice and results as usual</Tick>
                  </ul>
                </div>
              </section>}
            </>
          )}

          {/* January 2027 2-Week Courses: one-time purchases (below the plans while the monthly plan is still on sale) */}
          {onSale && <SpecialCourseMiniCards />}
        </div>
      </main>

      {data && plan && onSale && step.kind === 'choose' && (
        <ChooseStandardSheet initial={current} subs={subs} onClose={() => setStep({ kind: 'none' })} onContinue={(std) => setStep({ kind: 'review', standard: std, renewing: subs.some((s) => s.standard === std && s.status === 'active') })} />
      )}
      {data && plan && onSale && step.kind === 'review' && (
        <ReviewPaySheet plan={plan} standard={step.standard} renewing={step.renewing} autopayAvailable={data.autopayAvailable} busy={busy}
          onBack={() => setStep({ kind: 'choose' })} onClose={() => setStep({ kind: 'none' })}
          onPay={(auto) => { void start(step.standard, auto); }} />
      )}
      {offFor && <ConfirmOffDialog sub={offFor} busy={offBusy} onConfirm={confirmOff} onClose={() => setOffFor(null)} />}
    </div>
  );
};

export default SubscriptionPage;
