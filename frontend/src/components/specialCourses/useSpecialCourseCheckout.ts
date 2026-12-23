import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { loadRazorpayScript, resolveCheckoutKey, PAYMENTS_NOT_CONFIGURED_MESSAGE } from '../../utils/razorpay';
import { specialCoursesApi, type CourseCheckout } from '../../services/specialCourses';

export const orderPath = (orderId: string) => `/student/special-courses/order/${encodeURIComponent(orderId)}`;

/**
 * Razorpay Checkout for a Special Course (one-time ORDER; never a subscription).
 *  - The backend creates the order: course, amount, standard and group are decided there; only the course id is sent.
 *  - Enrolment happens only after the BACKEND verifies the payment (the result page verifies, then polls if needed).
 *  - Checkout closes itself when the order's validity window ends (Razorpay `timeout`).
 */
export const useSpecialCourseCheckout = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const failedReason = useRef<string | null>(null);
  const done = useCallback(() => { lock.current = false; setBusy(false); }, []);

  const open = useCallback((c: CourseCheckout) => {
    const key = resolveCheckoutKey(c.keyId);
    if (!key) { toast.error(PAYMENTS_NOT_CONFIGURED_MESSAGE); done(); return; }
    const options: Record<string, any> = {
      key, order_id: c.orderId, amount: c.amount, currency: c.currency || 'INR',
      name: 'LearnIQ', description: `${c.course.title} · one-time payment`,
      prefill: { name: c.prefill?.name || user?.name || '', email: c.prefill?.email || user?.email || '', contact: c.prefill?.contact || user?.phone || '' },
      notes: { course: c.course.id }, theme: { color: '#2E3A8C' },
      timeout: Math.max(60, Math.min(c.timeoutSeconds || 1800, 1800)),
      retry: { enabled: true },
      handler: (resp: { razorpay_payment_id: string; razorpay_signature: string; razorpay_order_id?: string }) => {
        failedReason.current = null;
        done();
        navigate(orderPath(c.orderId), { replace: true, state: { verify: { razorpay_order_id: resp.razorpay_order_id || c.orderId, razorpay_payment_id: resp.razorpay_payment_id, razorpay_signature: resp.razorpay_signature }, courseId: c.course.id } });
      },
      modal: {
        ondismiss: () => {
          done();
          if (failedReason.current) { const reason = failedReason.current; failedReason.current = null; navigate(orderPath(c.orderId), { state: { failed: reason, courseId: c.course.id } }); return; }
          toast('Payment cancelled. You have not been charged.');
        },
      },
    };
    const rz = new (window as any).Razorpay(options);
    rz.on('payment.failed', (resp: any) => {
      // the student may retry inside the same Checkout; the failure screen is shown only when they close it
      failedReason.current = resp?.error?.description || 'The payment failed.';
      toast.error(resp?.error?.description || 'The payment failed. Please try again.');
    });
    rz.open();
  }, [user, navigate, done]);

  const start = useCallback(async (courseId: string) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); failedReason.current = null;
    try {
      if (!(await loadRazorpayScript())) { toast.error('Could not load the payment gateway. Please check your internet connection and try again.'); done(); return; }
      open(await specialCoursesApi.createOrder(courseId));
    } catch (e: any) {
      toast.error(e?.message || 'Unable to start the payment. Please try again.', { duration: 6000 });
      done();
    }
  }, [open, done]);

  return { start, busy };
};
