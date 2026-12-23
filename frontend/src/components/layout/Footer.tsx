import React from 'react';
import { Link } from 'react-router-dom';
import { BrandLockup } from '../ui/Logo';
import { SOCIETY } from '../../constants/organization';
import { Mail, Phone, MapPin } from 'lucide-react';
import { COURSES_ENABLED } from '../../constants/features';

const Footer: React.FC = () => {
  return (
    <footer className="bg-surface border-t border-border-subtle pt-12 pb-8 transition-colors duration-200">
      <div className="page-container">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10 mb-10">
          {/* Brand */}
          <div className="lg:col-span-2">
            <BrandLockup size="md" />
            <p className="text-text-secondary text-sm leading-relaxed mt-4 max-w-sm">
              Online Olympiad exams, teacher interviews, live classes and verified certificates for Standard 1 to 10.
            </p>
          </div>

          {/* Quick Links */}
          <div>
            <h2 className="font-heading font-semibold text-text-primary mb-4 text-base">Quick Links</h2>
            <ul className="space-y-1">
              {[
                { label: 'Home', href: '/' },
                { label: 'Courses', href: '/courses' },
                { label: 'Live Classes', href: '/live-sessions' },
                { label: 'About LearnIQ', href: '/about' },
                { label: `About ${SOCIETY.name}`, href: '/about#virat-education-society' },
                { label: 'Contact', href: '/contact' },
              ].filter(link => COURSES_ENABLED || link.href !== '/courses').map(link => (
                <li key={link.label}>
                  <Link to={link.href} className="text-text-secondary hover:text-brand-primary text-sm inline-flex items-center min-h-[36px]">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Support & Contact */}
          <div>
            <h2 className="font-heading font-semibold text-text-primary mb-4 text-base">Support</h2>
            <div className="space-y-2">
              <p className="text-text-secondary text-sm font-semibold">LearnIQ Support</p>
              <a href="mailto:learniq.admin@gmail.com" className="flex items-center gap-2 text-text-secondary hover:text-brand-primary text-sm min-h-[32px]">
                <Mail className="w-3.5 h-3.5 text-brand-primary" /> learniq.admin@gmail.com
              </a>
              <a href="tel:+919552441233" className="flex items-center gap-2 text-text-secondary hover:text-brand-primary text-sm min-h-[32px]">
                <Phone className="w-3.5 h-3.5 text-brand-primary" /> +91 95524 41233
              </a>
              <p className="flex items-start gap-2 text-text-muted text-xs">
                <MapPin className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-brand-primary" /> Baner, Pune, Maharashtra
              </p>
            </div>
          </div>
        </div>

        {/* Standards (links into the course catalogue — hidden while courses are switched off) */}
        {COURSES_ENABLED && <div className="border-t border-border-subtle pt-8 pb-4">
          <p className="text-text-secondary text-xs font-medium mb-3">Classes available for:</p>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 10 }, (_, i) => i + 1).map(std => (
              <Link
                key={std}
                to={`/courses?standard=${std}`}
                className="px-3 py-1.5 text-xs bg-surface-alt border border-border-subtle rounded-full text-text-secondary hover:text-brand-primary hover:border-brand-primary/40 hover:bg-surface transition-all font-medium"
              >
                Std {std}
              </Link>
            ))}
          </div>
        </div>}

        {/* Organisation line: who runs LearnIQ (full details on the About page) */}
        <div className="border-t border-border-subtle pt-6 pb-2 text-center sm:text-left" data-testid="footer-society">
          <p className="text-text-secondary text-xs">
            <span className="font-semibold text-text-primary">LearnIQ</span> — {SOCIETY.affiliation}
            <span className="hidden sm:inline"> · </span><br className="sm:hidden" />
            <span className="text-text-muted">Regd. No. {SOCIETY.registrations.map((r) => r.number).join(' | ')}</span>
          </p>
        </div>

        <p className="pt-2 text-text-muted text-xs text-center sm:text-left">© {new Date().getFullYear()} LearnIQ. All rights reserved.</p>
      </div>
    </footer>
  );
};

export default Footer;

