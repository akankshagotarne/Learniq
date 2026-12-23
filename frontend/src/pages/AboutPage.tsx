import React, { useEffect, useState } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import api from '../services/api';
import { useLocation } from 'react-router-dom';
import { avatarSrc } from '../utils/avatar';
import { SOCIETY } from '../constants/organization';
import { Mail, MapPin, Phone } from 'lucide-react';

interface CompanyData {
  name: string; tagline: string; mission: string; vision: string; about: string;
  email: string; phone: string; address: string; founded: string;
  founders: { name: string; role: string; description: string; photo: string }[];
  team: { name: string; role: string; department: string; description: string; photo: string }[];
  socialLinks: { linkedin: string; twitter: string; instagram: string; youtube: string };
}

interface Person { name: string; role: string; photo: string; description: string }
const PersonRow: React.FC<{ p: Person }> = ({ p }) => (
  <li className="flex gap-4">
    <img src={p.photo} alt="" width={80} height={80} loading="lazy" className="w-20 h-20 rounded-xl object-cover object-top flex-shrink-0 bg-surface-alt border border-border-subtle"
      onError={e => { const i = e.currentTarget; i.onerror = null; i.src = avatarSrc(p.name, null, 160); }} />
    <div className="min-w-0"><h3 className="font-heading text-[1.0625rem] font-semibold text-text-primary">{p.name}</h3><p className="text-sm font-semibold text-brand-primary">{p.role}</p><p className="mt-1 text-sm text-text-secondary">{p.description}</p></div>
  </li>
);

const AboutPage: React.FC = () => {
  const [company, setCompany] = useState<CompanyData | null>(null);

  useEffect(() => {
    api.get('/admin/company').then(r => setCompany(r.data.company)).catch(() => {});
  }, []);

  // page title / description / structured data: LearnIQ as the brand, operating under Virat Education Society (facts only)
  useEffect(() => {
    const prevTitle = document.title;
    document.title = `About LearnIQ & ${SOCIETY.name}`;
    let meta = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    const created = !meta;
    if (!meta) { meta = document.createElement('meta'); meta.name = 'description'; document.head.appendChild(meta); }
    const prevDesc = meta.content;
    meta.content = `LearnIQ is an educational initiative of ${SOCIETY.name}, focused on accessible digital learning, Olympiad assessments, interviews and verifiable certificates.`;
    const ld = document.createElement('script');
    ld.type = 'application/ld+json'; ld.id = 'ld-organization';
    ld.text = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'EducationalOrganization',
      name: 'LearnIQ',
      url: 'https://www.learniq.study',
      parentOrganization: {
        '@type': 'Organization',
        name: SOCIETY.name,
      },
    });
    document.head.appendChild(ld);
    return () => { document.title = prevTitle; if (created) meta?.remove(); else if (meta) meta.content = prevDesc; ld.remove(); };
  }, []);

  // footer link "About Virat Education Society" -> /about#virat-education-society
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    return () => clearTimeout(t);
  }, [hash]);

  const c = company || {
    name: 'LearnIQ',
    tagline: 'Learn Smarter. Grow Better.',
    mission: 'To make quality education accessible to every student across India.',
    vision: 'A future where every child has access to world-class education.',
    about: 'LearnIQ is an innovative EdTech platform founded in 2024, dedicated to transforming how students from Standard 1 to 10 learn and grow.',
    email: 'learniq.admin@gmail.com',
    phone: '+91 95524 41233',
    address: 'Baner, Pune, Maharashtra',
    founded: '2024',
    founders: [], team: [],
    socialLinks: { linkedin: '', twitter: '', instagram: '', youtube: '' },
  };

  const coreTeam = [
    {
      name: 'Akanksha Gotarne',
      role: 'CEO',
      photo: '/assets/team/akanksha-gotarne.jpg',
      description: 'Directs strategic vision, platform innovation, and institutional partnerships to democratize quality education across India.',
    },
    {
      name: 'Kruti Kahane',
      role: 'CTO',
      photo: '/assets/team/kruti-kahane.jpg',
      description: 'Architects scalable technology infrastructure, engineering robust digital learning systems and high-availability cloud platforms.',
    },
    {
      name: 'Nikhil Kandangire',
      role: 'CMO',
      photo: '/assets/team/nikhil-kandangire.jpg',
      description: 'Drives student outreach, community engagement, and growth campaigns to bring interactive learning to learners nationwide.',
    },
  ];

  const teamMembers = [
    {
      name: 'Lokesh Bhave',
      role: 'Data Analyst',
      photo: '/assets/team/lokesh-bhave.jpg',
      description: 'Turns learning and exam data into clear insights. Specialist in Excel, SQL, Python, Tableau, and Power BI.',
    },
    {
      name: 'Shweta Kedari',
      role: 'Frontend Developer',
      photo: '/assets/team/shweta-kedari.jpg',
      description: 'Builds intuitive, accessible, and responsive user interfaces that deliver seamless client-side learning experiences across all devices.',
    },
    {
      name: 'Monu Rajbhar',
      role: 'Backend Developer',
      photo: '/assets/team/monu-rajbhar.jpg',
      description: 'Engineers high-performance RESTful APIs, robust authentication workflows, and resilient server-side microservices.',
    },
    {
      name: 'Pooja Dahiphale',
      role: 'Database Manager',
      photo: '/assets/team/pooja-dahiphale.jpg',
      description: 'Manages relational data schemas, query optimization, and persistent data indexing for student progress and assessment tracking.',
    },
    {
      name: 'Vedant Patil',
      role: 'Team Member',
      photo: '/assets/team/vedant-patil.jpg',
      description: 'Contributes to building and improving the LearnIQ learning platform for students across India.',
    },
    {
      name: 'Shritej Konde',
      role: 'Team Member',
      photo: '/assets/team/shritej-konde.jpg',
      description: 'Contributes to building and improving the LearnIQ learning platform for students across India.',
    },
    {
      name: 'Piyush Pardhe',
      role: 'Team Member',
      photo: '/assets/team/piyush-pardhe.jpg',
      description: 'Contributes to building and improving the LearnIQ learning platform for students across India.',
    },
    {
      name: 'Shreya Dixit',
      role: 'Team Member',
      photo: '/assets/team/shreya-dixit.jpg',
      description: 'Contributes to building and improving the LearnIQ learning platform for students across India.',
    },
    {
      name: 'Shrawani Pawal',
      role: 'Team Member',
      photo: '/assets/team/shrawani-pawal.jpg',
      description: 'Contributes to building and improving the LearnIQ learning platform for students across India.',
    },
  ];

  const h2 = 'font-heading text-2xl font-semibold text-text-primary';
  return (
    <div className="min-h-screen bg-page flex flex-col text-text-primary">
      <Navbar />
      <main className="pt-24 pb-16 flex-1">
        <div className="page-container max-w-5xl">
          <h1 className="font-heading text-3xl sm:text-4xl font-semibold">About LearnIQ</h1>
          <p className="mt-2 text-lg text-text-secondary">{c.tagline}</p>

          <section className="mt-10"><h2 className={h2}>Who We Are</h2><p className="mt-3 max-w-[70ch] leading-relaxed text-text-secondary">{c.about}</p></section>
          <dl className="mt-8 grid sm:grid-cols-3 gap-6">
            {[['Our mission', c.mission], ['Our vision', c.vision], ['Our values', 'Quality education for all. Innovation in learning. Empowering teachers and students across India.']].map(([t, d]) => <div key={t}><dt className="font-heading font-semibold">{t}</dt><dd className="mt-1 text-[0.9375rem] leading-relaxed text-text-secondary">{d}</dd></div>)}
          </dl>

          <section id="virat-education-society" data-testid="about-society" aria-labelledby="ves-heading" className="mt-12 scroll-mt-24 border-t border-border-subtle pt-8">
            <h2 id="ves-heading" className={h2}>About LearnIQ &amp; {SOCIETY.name}</h2>
            <div className="mt-3 space-y-3 max-w-[70ch] leading-relaxed text-text-secondary">
              <p>LearnIQ is an educational initiative operating under {SOCIETY.name}. LearnIQ focuses on making learning more accessible through digital educational tools, assessments, examinations and learning experiences - including the LearnIQ Olympiad tests, teacher interviews and verifiable certificates.</p>
              <p>{SOCIETY.name} provides the organisational context under which the LearnIQ initiative operates. LearnIQ continues to serve as the primary educational brand.</p>
            </div>
          </section>

          <section className="mt-12 border-t border-border-subtle pt-8" aria-labelledby="founder">
            <h2 id="founder" className={h2}>Founder and mentor</h2>
            <div className="mt-5 grid sm:grid-cols-[14rem_minmax(0,1fr)] gap-6 sm:gap-8">
              <img src="/assets/team/mayur-raut.jpg" alt="Prof. Mayur Raut" className="w-56 h-72 object-cover object-top rounded-xl border border-border-subtle bg-surface-alt"
                onError={e => { const i = e.currentTarget; i.onerror = null; i.src = avatarSrc('Mayur Raut', null, 400); }} />
              <div className="space-y-3 leading-relaxed text-text-secondary">
                <div><h3 className="font-heading text-xl font-semibold text-text-primary">Prof. Mayur Raut</h3><p className="font-semibold text-brand-primary">Founder &amp; MD (Chairman)</p></div>
                <p>With years of dedicated academic mentorship and a deep passion for student-centric pedagogy, Prof. Mayur Raut conceptualized LearnIQ to bridge the divide between conventional schooling and modern digital learning.</p>
                <p>He guides the platform’s core educational framework, ensuring that lessons foster genuine conceptual clarity, analytical thinking, and lifelong curiosity. Under his mentorship, LearnIQ is built to deliver quality, supportive, and accessible education to every child across India.</p>
                <blockquote className="border-l-4 border-brand-primary pl-4 text-text-primary">“True education goes beyond textbooks and exams—it is about igniting genuine curiosity in a young mind and nurturing the confidence to question, understand, and grow.”</blockquote>
              </div>
            </div>
          </section>

          <section className="mt-12 border-t border-border-subtle pt-8"><h2 className={h2}>Core team</h2><ul className="mt-5 grid md:grid-cols-2 lg:grid-cols-3 gap-6">{coreTeam.map(p => <PersonRow key={p.name} p={p} />)}</ul></section>
          <section className="mt-12 border-t border-border-subtle pt-8"><h2 className={h2}>Team members</h2><ul className="mt-5 grid md:grid-cols-2 lg:grid-cols-3 gap-6">{teamMembers.map(p => <PersonRow key={p.name} p={p} />)}</ul></section>

          <section className="mt-12 border-t border-border-subtle pt-8">
            <h2 className={h2}>Get in touch</h2>
            <p className="mt-1 text-text-secondary">LearnIQ Support helps with the platform, exams, interviews and certificates.</p>
            <ul className="mt-4 flex flex-col sm:flex-row sm:flex-wrap gap-x-8 gap-y-1">
              <li><a href={`mailto:${c.email}`} className="link-btn"><Mail className="w-4 h-4" aria-hidden /> {c.email}</a></li>
              <li><a href={`tel:${c.phone.replace(/\s/g, '')}`} className="link-btn"><Phone className="w-4 h-4" aria-hidden /> {c.phone}</a></li>
              <li className="inline-flex items-center gap-1.5 min-h-[44px] text-sm text-text-secondary"><MapPin className="w-4 h-4" aria-hidden /> {c.address}</li>
            </ul>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default AboutPage;
