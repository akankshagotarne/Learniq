import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Award, Download, Loader2, Receipt } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { EmptyRow, PageHeader, SkeletonRows } from '../../components/ui/page';
import { olympiadApi, olympiadErrorMessage } from '../../services/olympiad';
import { downloadCertificate } from '../../services/certificates';
import { transactionsApi, type TxRow } from '../../services/studentTransactions';
import { isResultReleased, type OlympiadCertificate } from '../../types/olympiad';

interface Item { id: string; kind: 'certificate' | 'receipt'; title: string; detail: string; run: () => Promise<unknown> }
type Filter = 'all' | 'certificate' | 'receipt';

const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));

/** Student → Downloads: the certificates and payment receipts that also live on Results and Payments, together. Files come from the same endpoints. */
const StudentDownloadsPage: React.FC = () => {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let on = true;
    Promise.allSettled([
      olympiadApi.completed(),
      transactionsApi.list({ tab: 'payments', type: '', status: 'SUCCESS', component: '', method: '', search: '', range: '', from: '', to: '', page: 1, limit: 50 }),
    ]).then(([c, t]) => {
      if (!on) return;
      const cert = (x: OlympiadCertificate | null | undefined, name: string, exam: string): Item[] => (x && x.status !== 'REVOKED' ? [{ id: x.certificateNumber, kind: 'certificate', title: name, detail: exam, run: () => downloadCertificate(x.certificateNumber) }] : []);
      const certs = c.status === 'fulfilled' ? c.value.filter(e => isResultReleased(e.result)).flatMap(e => [...cert(e.certificate, 'Result certificate', e.title), ...cert(e.participationCertificate, 'Participation certificate', e.title)]) : [];
      const receipts = t.status === 'fulfilled' ? t.value.items.filter((r: TxRow) => r.receiptAvailable).map((r: TxRow): Item => ({ id: r.id, kind: 'receipt', title: `Payment receipt, ₹${Number(r.amount || 0).toLocaleString('en-IN')}`, detail: `${r.detail || r.description}, ${day(r.date)}`, run: () => transactionsApi.receipt(r.id) })) : [];
      setFailed(c.status === 'rejected' || t.status === 'rejected');
      setItems([...certs, ...receipts]);
    });
    return () => { on = false; };
  }, []);

  const start = async (i: Item) => {
    setBusy(i.id);
    try { await i.run(); } catch (e: any) { toast.error(e?.response ? olympiadErrorMessage(e, 'The file could not be downloaded. Please try again.') : e?.message || 'The file could not be downloaded. Please try again.'); } finally { setBusy(''); }
  };

  const list = (items || []).filter(i => filter === 'all' || i.kind === filter);
  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-4xl mx-auto">
          <PageHeader title="Downloads" description="Your certificates and payment receipts in one place." />
          <div role="tablist" aria-label="Type of download" className="scroll-row border-b border-border-subtle mb-4">
            {([['all', 'All'], ['certificate', 'Certificates'], ['receipt', 'Receipts']] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`min-h-[44px] min-w-[44px] px-3 text-sm font-semibold border-b-[3px] focus-visible:outline-offset-[-3px] ${filter === k ? 'border-brand-primary text-brand-primary' : 'border-transparent text-text-secondary'}`}>{l}</button>
            ))}
          </div>
          {failed && <p role="alert" className="mb-3 text-sm text-danger">Some downloads could not be loaded. Reload the page to try again.</p>}
          {items === null ? <SkeletonRows /> : list.length === 0 ? (
            <EmptyRow icon={Download} title="Nothing to download yet" text="Certificates appear after results are published. Receipts appear after a payment." action={<Link to="/student/exams" className="btn-secondary">See my exams</Link>} />
          ) : (
            <div className="row-list">
              {list.map(i => (
                <button key={i.kind + i.id} type="button" className="list-row disabled:opacity-60" disabled={!!busy} onClick={() => start(i)} aria-label={`Download ${i.title}, ${i.detail}`} data-testid="download-item">
                  <span className="row-icon">{i.kind === 'certificate' ? <Award className="w-[1.125rem] h-[1.125rem]" aria-hidden /> : <Receipt className="w-[1.125rem] h-[1.125rem]" aria-hidden />}</span>
                  <span className="min-w-0 flex-1"><span className="block text-[0.9375rem] font-semibold break-words">{i.title}</span><span className="block text-sm text-text-secondary break-words">{i.detail}</span></span>
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-primary">{busy === i.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Download className="w-4 h-4" aria-hidden />}<span className="hidden sm:inline">Download</span></span>
                </button>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default StudentDownloadsPage;
