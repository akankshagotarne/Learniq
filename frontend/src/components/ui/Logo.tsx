import React from 'react';
import { Link } from 'react-router-dom';
import { SOCIETY } from '../../constants/organization';

/** The bolt alone (collapsed sidebar). */
export const LogoMark: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <img src="/assets/brand/logo-bolt-128.png" alt="" width={size} height={size} style={{ width: size, height: size }} className="object-contain flex-shrink-0" />
);

const Logo: React.FC<{ size?: 'sm' | 'md' | 'lg'; className?: string }> = ({ size = 'md', className = '' }) => {
  const s = { sm: { icon: 26, text: 'text-xl' }, md: { icon: 34, text: 'text-2xl' }, lg: { icon: 48, text: 'text-4xl' } }[size];
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark size={s.icon} />
      <span className={`font-display font-extrabold ${s.text} leading-none text-text-primary tracking-tight`}>Learn<span className="text-[#7A35E8] dark:text-[#BBA0FF]">IQ</span></span>
    </span>
  );
};

export const LogoLink: React.FC<{ to?: string; size?: 'sm' | 'md' | 'lg' }> = ({ to = '/', size = 'md' }) => (
  <Link to={to} aria-label="LearnIQ home" className="inline-flex items-center"><Logo size={size} /></Link>
);

/**
 * The secondary brand line: LearnIQ stays the primary brand, the society is named underneath in small, muted text.
 * The only wording used across the site (constants/organization.ts), so every page says the same thing.
 */
export const AffiliationLine: React.FC<{ className?: string }> = ({ className = '' }) => (
  <p className={`text-text-secondary font-medium leading-tight ${className}`} data-testid="society-affiliation">
    {SOCIETY.affiliation}
  </p>
);

/** LearnIQ logo with the affiliation line beside the bolt, under the name (app header, sidebar, public header, footer). */
export const BrandLockup: React.FC<{ size?: 'sm' | 'md'; to?: string; showLine?: boolean; lineClassName?: string }> = ({ size = 'md', to = '/', showLine = true, lineClassName = '' }) => (
  <Link to={to} aria-label="LearnIQ home" className="inline-flex items-center gap-2 min-w-0 max-w-full min-h-[44px]">
    <LogoMark size={size === 'sm' ? 28 : 36} />
    <span className="min-w-0">
      <span className={`block font-display font-extrabold ${size === 'sm' ? 'text-xl' : 'text-2xl'} leading-none text-text-primary tracking-tight`}>Learn<span className="text-[#7A35E8] dark:text-[#BBA0FF]">IQ</span></span>
      {showLine && <AffiliationLine className={`${size === 'sm' ? 'text-[10.5px]' : 'text-xs'} mt-0.5 ${lineClassName}`} />}
    </span>
  </Link>
);

export default Logo;
