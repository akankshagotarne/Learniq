import type React from 'react';
import {
  Award, BarChart2, Bell, BookOpen, CalendarClock, ClipboardList, CreditCard, Crown, Download, Gift, GraduationCap, HelpCircle, Home,
  Info, Layers, LifeBuoy, ListOrdered, MessageCircle, Radio, Receipt, Rocket, Settings, Share2, Trophy, User, UserCheck, Users, Video,
} from 'lucide-react';
import { COURSES_ENABLED } from '../../constants/features';

/**
 * The one place that decides what is in the menus (desktop sidebar, phone tab bar, "More" screen, search). Every entry is a real route in App.tsx;
 * who may open a route is decided there and by the backend, never here.
 */
export type Role = 'student' | 'teacher' | 'admin';

export interface NavItem {
  label: string;
  href: string;
  icon: React.FC<any>;
  /** other paths that belong to this entry: they highlight it too */
  also?: string[];
  /** only this exact path highlights the entry (its neighbours have longer paths) */
  exact?: boolean;
  /** shown only on the "More" screen and in search, because a page already leads to it */
  moreOnly?: boolean;
  /** course screens: hidden while COURSES_ENABLED is false */
  courses?: boolean;
}
export interface NavGroup { title: string; items: NavItem[] }

const student: NavGroup[] = [
  { title: 'Learning', items: [
    { label: 'Home', href: '/student', icon: Home, exact: true },
    { label: '2-Week Courses', href: '/student/special-courses', icon: Rocket },
    { label: 'My courses', href: '/student/my-courses', icon: GraduationCap, courses: true },
    { label: 'Courses', href: '/courses', icon: BookOpen, courses: true },
    { label: 'My exams', href: '/student/exams', icon: ClipboardList, also: ['/student/olympiad'] },
    { label: 'Interviews', href: '/student/interviews', icon: Video, also: ['/student/interview/'] },
    { label: 'Live classes', href: '/live-sessions', icon: Radio },
    { label: 'My results', href: '/student/certificates', icon: Award, also: ['/student/leaderboard', '/student/interview-results', '/student/progress'] },
    { label: 'Leaderboard', href: '/student/leaderboard', icon: Trophy, moreOnly: true },
    { label: 'Interview results', href: '/student/interview-results', icon: Video, moreOnly: true },
    { label: 'Progress', href: '/student/progress', icon: BarChart2, moreOnly: true },
    { label: 'Downloads', href: '/student/downloads', icon: Download },
  ] },
  { title: 'Plan and payments', items: [
    { label: 'Courses & Plans', href: '/student/subscription', icon: Crown },
    { label: 'Payments', href: '/student/payments', icon: Receipt },
    { label: 'Credits, Refer & Earn', href: '/student/refer', icon: Gift },
  ] },
  { title: 'Account', items: [
    { label: 'Profile', href: '/student/profile', icon: User },
    { label: 'My standard', href: '/student/standard', icon: Layers, moreOnly: true },
    { label: 'Settings', href: '/student/settings', icon: Settings },
    { label: 'Help & support', href: '/help-support', icon: HelpCircle },
  ] },
];

const teacher: NavGroup[] = [
  { title: 'Teaching', items: [
    { label: 'Dashboard', href: '/teacher', icon: Home, exact: true },
    { label: 'Courses', href: '/teacher/courses', icon: BookOpen, courses: true },
    { label: 'Live classes', href: '/teacher/live', icon: Radio },
    { label: 'Interviews', href: '/teacher/interview', icon: Video },
    { label: 'Students', href: '/teacher/students', icon: Users },
    { label: 'Exams', href: '/teacher/exams', icon: ClipboardList, also: ['/teacher/olympiad'] },
    { label: 'Student questions', href: '/teacher/doubts', icon: MessageCircle },
  ] },
  { title: 'Account', items: [
    { label: 'Mentor referrals', href: '/teacher/referrals', icon: Share2 },
    { label: 'Profile', href: '/teacher/profile', icon: User },
    { label: 'Settings', href: '/teacher/settings', icon: Settings },
    { label: 'Help & support', href: '/help-support', icon: HelpCircle },
  ] },
];

const admin: NavGroup[] = [
  { title: 'Overview', items: [
    { label: 'Dashboard', href: '/admin', icon: Home, exact: true },
    { label: 'Student analytics', href: '/admin/olympiad/analytics', icon: BarChart2 },
  ] },
  { title: 'Academic', items: [
    { label: 'Courses', href: '/admin/courses', icon: BookOpen, courses: true },
    { label: 'Events and exams', href: '/admin/olympiad/exam-management', icon: CalendarClock },
    { label: 'Olympiad records', href: '/admin/olympiad', icon: Trophy, exact: true },
    { label: 'Results and ranks', href: '/admin/olympiad/results', icon: ListOrdered },
    { label: 'Engineering test', href: '/admin/engineering', icon: GraduationCap },
    { label: 'Special courses', href: '/admin/special-courses', icon: Rocket },
  ] },
  { title: 'People', items: [
    { label: 'Students', href: '/admin/students', icon: Users },
    { label: 'Teachers', href: '/admin/teachers', icon: UserCheck },
    { label: 'Support requests', href: '/admin/support', icon: LifeBuoy },
  ] },
  { title: 'Operations', items: [
    { label: 'Live classes', href: '/admin/live', icon: Radio },
    { label: 'Interviews', href: '/admin/interviews', icon: Video },
    { label: 'Interview schedule', href: '/admin/interview-schedule', icon: CalendarClock },
  ] },
  { title: 'Finance', items: [
    { label: 'Payments', href: '/admin/payments', icon: CreditCard },
    { label: 'Subscriptions', href: '/admin/payments?type=subscription', icon: Crown },
    { label: 'Credits and referrals', href: '/admin/refer-earn', icon: Gift },
  ] },
  { title: 'Administration', items: [
    { label: 'Send notification', href: '/admin/notifications', icon: Bell },
    { label: 'About page', href: '/about', icon: Info },
  ] },
];

const on = (groups: NavGroup[]): NavGroup[] =>
  groups.map(g => ({ ...g, items: g.items.filter(i => COURSES_ENABLED || !i.courses) })).filter(g => g.items.length > 0);

export const NAV: Record<Role, NavGroup[]> = { student: on(student), teacher: on(teacher), admin: on(admin) };

/** Phone tab bar: the four places used most; everything else is on the "More" screen. */
export const TABS: Record<Role, NavItem[]> = {
  student: [
    { label: 'Home', href: '/student', icon: Home, exact: true },
    { label: 'Exams', href: '/student/exams', icon: ClipboardList, also: ['/student/olympiad'] },
    { label: 'Interviews', href: '/student/interviews', icon: Video, also: ['/student/interview/'] },
    { label: 'Results', href: '/student/certificates', icon: Award, also: ['/student/leaderboard', '/student/interview-results', '/student/progress'] },
  ],
  teacher: [
    { label: 'Home', href: '/teacher', icon: Home, exact: true },
    { label: 'Live', href: '/teacher/live', icon: Radio },
    { label: 'Interviews', href: '/teacher/interview', icon: Video },
    { label: 'Students', href: '/teacher/students', icon: Users },
  ],
  admin: [
    { label: 'Home', href: '/admin', icon: Home, exact: true },
    { label: 'Events', href: '/admin/olympiad/exam-management', icon: Trophy, also: ['/admin/olympiad'] },
    { label: 'People', href: '/admin/students', icon: Users, also: ['/admin/teachers', '/admin/support'] },
    { label: 'Payments', href: '/admin/payments', icon: CreditCard, also: ['/admin/refer-earn'] },
  ],
};

/** Same page with a preset filter (Payments / Subscriptions): the query decides which entry is highlighted. */
export const isActive = (item: NavItem, path: string, search = ''): boolean => {
  const [itemPath, itemQuery] = item.href.split('?');
  if (itemQuery) return path === itemPath && search === `?${itemQuery}`;
  if (path === '/admin/payments' && item.href === path) return !search.includes('type=subscription');
  const under = (base: string) => path === base || path.startsWith(base.endsWith('/') ? base : `${base}/`);
  if (item.also?.some(under)) return true;
  return item.exact ? path === item.href : under(item.href);
};
