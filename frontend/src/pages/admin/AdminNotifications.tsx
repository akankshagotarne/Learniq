import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Send } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { PageHeader } from '../../components/ui/page';
import { ConfirmDialog } from '../../components/admin/ProfileParts';
import api from '../../services/api';

const AUDIENCE = [
  { key: 'student', label: 'All students' }, { key: 'teacher', label: 'All teachers' }, { key: 'all', label: 'Everyone' },
] as const;

/** Admin → Send notification. Uses the existing admin-only endpoint POST /admin/notifications; the message shows under the bell of each person. */
const AdminNotifications: React.FC = () => {
  const [to, setTo] = useState<(typeof AUDIENCE)[number]['key']>('student');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<{ title?: string; message?: string }>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    const bad = { title: title.trim() ? undefined : 'Enter a title.', message: message.trim() ? undefined : 'Enter a message.' };
    setErrors(bad);
    if (!bad.title && !bad.message) setConfirm(true);
  };
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/admin/notifications', { title: title.trim(), message: message.trim(), type: 'announcement', roles: to === 'all' ? ['student', 'teacher', 'admin'] : [to] });
      toast.success(r.data.message || 'Notification sent.');
      setTitle(''); setMessage(''); setConfirm(false);
    } catch (e: any) { toast.error(e?.response?.data?.message || 'The notification could not be sent. Please try again.'); }
    finally { setBusy(false); }
  };
  const label = AUDIENCE.find(a => a.key === to)!.label;

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-3xl mx-auto">
          <PageHeader title="Send notification" description="The message appears under the bell in LearnIQ. It is not sent by email or SMS." />
          <form onSubmit={check} noValidate className="card-soft p-4 sm:p-5 space-y-4">
            <div>
              <label className="input-label" htmlFor="n-to">Send to</label>
              <select id="n-to" value={to} onChange={e => setTo(e.target.value as typeof to)} className="input-field">{AUDIENCE.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}</select>
            </div>
            <div>
              <label className="input-label" htmlFor="n-title">Title</label>
              <input id="n-title" value={title} maxLength={120} onChange={e => { setTitle(e.target.value); setErrors(x => ({ ...x, title: undefined })); }} className="input-field" aria-invalid={!!errors.title} aria-describedby="n-title-e" />
              <p id="n-title-e" role="alert" className="text-sm font-semibold text-danger">{errors.title}</p>
            </div>
            <div>
              <label className="input-label" htmlFor="n-msg">Message</label>
              <textarea id="n-msg" rows={4} value={message} maxLength={600} onChange={e => { setMessage(e.target.value); setErrors(x => ({ ...x, message: undefined })); }} className="input-field" aria-invalid={!!errors.message} aria-describedby="n-msg-e" />
              <p id="n-msg-e" role="alert" className="text-sm font-semibold text-danger">{errors.message}</p>
            </div>
            <button type="submit" disabled={busy} className="btn-primary">{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Send className="w-4 h-4" aria-hidden />} Send notification</button>
          </form>
        </div>
      </main>
      <ConfirmDialog open={confirm} busy={busy} title={`Send to ${label.toLowerCase()}?`} message={<><b className="text-text-primary">{title.trim()}</b><br />{message.trim()}</>} note="A sent notification cannot be taken back."
        confirmLabel="Send notification" onConfirm={send} onCancel={() => setConfirm(false)} />
    </div>
  );
};

export default AdminNotifications;
