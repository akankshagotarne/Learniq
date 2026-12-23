import React, { useState } from 'react';
import { Mail, MapPin, Phone, Send } from 'lucide-react';
import SocietyDetails from '../components/organization/SocietyDetails';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';

const EMAIL = 'learniq.admin@gmail.com';
const FAQS = [
  { q: 'Which standards can take the exams?', a: 'Standard 1 to Standard 10. Students outside these standards can choose "Others" and see the exams that are open to them.' },
  { q: 'How do live classes work?', a: 'Live classes run inside your web browser. You can see and hear the teacher, use the chat and ask questions during the class.' },
  { q: 'Do all events have an interview?', a: 'No. Some events are Exam Only. When an event includes an interview, it is shown on the exam before you pay.' },
  { q: 'I paid but the exam is still locked. What should I do?', a: 'Log in, open Help and support and send a ticket with the payment ID. The team checks the payment and replies there.' },
  { q: 'How can someone check my certificate?', a: 'Every certificate has a number and a link. Opening the link shows whether the certificate is valid.' },
];
const TOPICS = ['Exams and registration', 'Live classes', 'Teaching on LearnIQ', 'Payments', 'Something else'];

/** The form opens the visitor's own e-mail app with the message filled in: nothing is claimed to be sent before they press Send there. */
const ContactPage: React.FC = () => {
  const [f, setF] = useState({ name: '', topic: TOPICS[0], message: '' });
  const [opened, setOpened] = useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    window.location.href = `mailto:${EMAIL}?subject=${encodeURIComponent(`LearnIQ: ${f.topic}`)}&body=${encodeURIComponent(`${f.message.trim()}\n\n${f.name.trim()}`)}`;
    setOpened(true);
  };

  return (
    <div className="min-h-screen bg-page text-text-primary flex flex-col">
      <Navbar />
      <main className="flex-1 pt-24 pb-16">
        <div className="page-container max-w-6xl">
          <h1 className="font-heading text-3xl sm:text-4xl font-semibold">Contact us</h1>
          <p className="mt-2 text-text-secondary max-w-xl">Call or write to the LearnIQ team. If you already have an account, Help and support inside the app is the quickest way to reach us.</p>

          <div className="mt-6 grid sm:grid-cols-3 gap-3">
            <a href="tel:+919552441233" className="card-soft p-4 flex gap-3 hover:border-brand-primary"><Phone className="w-5 h-5 mt-0.5 text-brand-primary" aria-hidden /><span><span className="block text-sm text-text-secondary">Call LearnIQ Support</span><span className="block font-semibold">+91 95524 41233</span><span className="block text-sm text-text-secondary">Mon to Sat, 9 AM to 8 PM</span></span></a>
            <a href={`mailto:${EMAIL}`} className="card-soft p-4 flex gap-3 hover:border-brand-primary min-w-0"><Mail className="w-5 h-5 mt-0.5 text-brand-primary flex-shrink-0" aria-hidden /><span className="min-w-0"><span className="block text-sm text-text-secondary">Email LearnIQ Support</span><span className="block font-semibold [overflow-wrap:anywhere]">{EMAIL}</span></span></a>
            <div className="card-soft p-4 flex gap-3"><MapPin className="w-5 h-5 mt-0.5 text-brand-primary" aria-hidden /><span><span className="block text-sm text-text-secondary">LearnIQ Office</span><span className="block font-semibold">Baner, Pune, Maharashtra</span></span></div>
          </div>

          <div className="mt-10 grid lg:grid-cols-2 gap-10">
            <section aria-labelledby="write">
              <h2 id="write" className="font-heading text-xl font-semibold">Write to us</h2>
              <form onSubmit={submit} className="mt-4 space-y-4">
                <div><label htmlFor="c-name" className="input-label">Your name</label><input id="c-name" required autoComplete="name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} className="input-field" /></div>
                <div><label htmlFor="c-topic" className="input-label">Topic</label><select id="c-topic" value={f.topic} onChange={e => setF({ ...f, topic: e.target.value })} className="input-field">{TOPICS.map(t => <option key={t}>{t}</option>)}</select></div>
                <div><label htmlFor="c-msg" className="input-label">Message</label><textarea id="c-msg" required rows={5} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} className="input-field" /></div>
                <button type="submit" className="btn-primary"><Send className="w-4 h-4" aria-hidden /> Open in my email app</button>
                <p className="text-sm text-text-secondary" role="status">{opened ? `Your email app should be open. Press Send there. If nothing opened, write to ${EMAIL}.` : 'Your message opens in your email app, ready to send.'}</p>
              </form>
            </section>
            <section aria-labelledby="faq">
              <h2 id="faq" className="font-heading text-xl font-semibold">Common questions</h2>
              <div className="mt-4 row-list">
                {FAQS.map(x => <details key={x.q} className="group"><summary className="cursor-pointer min-h-[48px] px-4 py-3 font-semibold text-[0.9375rem]">{x.q}</summary><p className="px-4 pb-4 text-[0.9375rem] text-text-secondary">{x.a}</p></details>)}
              </div>
            </section>
          </div>

          {/* The society LearnIQ operates under, clearly separate from LearnIQ Support */}
          <div className="mt-12"><SocietyDetails compact headingLevel="h2" /></div>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default ContactPage;
