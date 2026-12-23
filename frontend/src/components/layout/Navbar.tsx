import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Search, Menu, X, ChevronDown, LogOut, User, Settings, BookOpen, Home } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { BrandLockup } from '../ui/Logo';
import ThemeToggle from '../ui/ThemeToggle';
import { COURSES_ENABLED } from '../../constants/features';
import api from '../../services/api';
import { Notification } from '../../types';
import { avatarSrc } from '../../utils/avatar';

const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Escape closes whichever menu is open (mobile menu, notifications, account)
  useEffect(() => {
    if (!isMobileOpen && !showNotifs && !isProfileOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setIsMobileOpen(false); setShowNotifs(false); setIsProfileOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isMobileOpen, showNotifs, isProfileOpen]);

  useEffect(() => {
    if (user) {
      api.get('/notifications').then(r => setNotifications(r.data.notifications || [])).catch(() => {});
    }
  }, [user]);

  const unreadCount = notifications.filter(n => !n.isRead).length;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) navigate(`/courses?search=${encodeURIComponent(searchQuery)}`);
  };

  const getDashboardPath = () => {
    if (!user) return '/';
    if (user.role === 'admin') return '/admin';
    if (user.role === 'teacher') return '/teacher';
    return '/student';
  };

  const navLinks = [
    { label: 'Home', href: '/', icon: Home },
    { label: 'Courses', href: '/courses', icon: BookOpen },
    { label: 'Live Classes', href: '/live-sessions', icon: null },
    { label: 'About', href: '/about', icon: null },
    { label: 'Contact', href: '/contact', icon: null },
  ].filter(link => COURSES_ENABLED || link.href !== '/courses');

  return (
    <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
      isScrolled
        ? 'bg-surface backdrop-blur-xl border-b border-border-subtle '
        : 'bg-surface backdrop-blur-md border-b border-border-subtle'
    }`}>
      <div className="page-container">
        <div className="flex items-center justify-between h-16">
          {/* Logo (the compact size on phones leaves room for the account buttons) */}
          {/* + the secondary "An Initiative of Virat Education Society" line; LearnIQ stays the primary brand */}
          <span className="sm:hidden min-w-0"><BrandLockup size="sm" /></span>
          <span className="hidden sm:block"><BrandLockup size="md" /></span>

          {/* Desktop Nav */}
          <div className="hidden lg:flex items-center gap-1">
            {navLinks.map(link => (
              <Link
                key={link.label}
                to={link.href}
                className="px-4 py-2 text-text-secondary hover:text-text-primary hover:bg-surface-alt rounded-xl text-sm font-medium transition-all duration-200"
              >
                {link.label}
              </Link>
            ))}
          </div>

          {/* Right Side */}
          <div className="flex items-center gap-1 sm:gap-3 min-w-0">
            {/* Search (it searches courses, so it is hidden while courses are switched off) */}
            {COURSES_ENABLED && <form onSubmit={handleSearch} className="hidden md:flex items-center">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search courses..."
                  className="pl-9 pr-4 py-2 bg-surface-alt dark:bg-surface-alt border border-border-subtle dark:border-border-subtle rounded-full text-sm text-text-primary dark:text-text-primary placeholder-text-muted
                    focus:outline-none focus:bg-white dark:focus:bg-surface focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 w-44 focus:w-60 transition-all"
                />
              </div>
            </form>}

            {/* Theme Toggle Button (inside the menu on phones) */}
            <div className="hidden sm:block"><ThemeToggle /></div>

            {user ? (
              <>
                {/* Notifications */}
                <div className="relative">
                  <button
                    onClick={() => { setShowNotifs(!showNotifs); setIsProfileOpen(false); }}
                    className="relative w-10 h-10 inline-flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface-alt rounded-xl transition-all"
                    aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
                    aria-expanded={showNotifs}
                  >
                    <Bell className="w-5 h-5" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-danger-fill rounded-full flex items-center justify-center text-xs font-bold text-white">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    )}
                  </button>

                  {showNotifs && (
                    <div className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-80 bg-surface border border-border-subtle rounded-2xl py-2 shadow-xl animate-slide-down z-50">
                      <div className="px-4 py-2 border-b border-border-subtle flex items-center justify-between">
                        <p className="text-sm font-semibold text-text-primary">Notifications</p>
                        {unreadCount > 0 && <span className="badge-primary text-xs">{unreadCount} new</span>}
                      </div>
                      <div className="max-h-80 overflow-y-auto divide-y divide-border-subtle">
                        {notifications.length === 0 ? (
                          <p className="text-text-muted text-sm text-center py-6">No notifications</p>
                        ) : (
                          notifications.slice(0, 10).map(n => (
                            <div key={n._id} className={`px-4 py-3 hover:bg-surface-alt cursor-pointer transition-all ${!n.isRead ? 'bg-brand-soft' : ''}`}>
                              <p className="text-sm font-medium text-text-primary">{n.title}</p>
                              <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">{n.message}</p>
                              <p className="text-xs text-text-muted mt-1">{new Date(n.createdAt).toLocaleDateString()}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Profile */}
                <div className="relative">
                  <button
                    onClick={() => { setIsProfileOpen(!isProfileOpen); setShowNotifs(false); }}
                    className="flex items-center gap-2 p-1.5 min-h-[44px] hover:bg-surface-alt rounded-xl transition-all"
                    aria-label="Account menu"
                    aria-expanded={isProfileOpen}
                  >
                    <img
                      src={avatarSrc(user.name, user.avatar, 40)}
                      alt={user.name}
                      className="w-8 h-8 rounded-full object-cover border border-border-subtle"
                    />
                    <ChevronDown className="w-4 h-4 text-text-secondary hidden sm:block" />
                  </button>

                  {isProfileOpen && (
                    <div className="absolute right-0 top-12 w-56 max-w-[calc(100vw-1.5rem)] bg-surface border border-border-subtle rounded-2xl py-2 shadow-xl animate-slide-down z-50">
                      <div className="px-4 py-3 border-b border-border-subtle">
                        <p className="text-sm font-semibold text-text-primary break-words">{user.name}</p>
                        <p className="text-xs text-text-secondary capitalize">{user.role}</p>
                      </div>
                      <Link
                        to={getDashboardPath()}
                        className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-text-secondary hover:text-text-primary hover:bg-surface-alt transition-all"
                        onClick={() => setIsProfileOpen(false)}
                      >
                        <User className="w-4 h-4 text-brand-primary" /> Dashboard
                      </Link>
                      <Link
                        to="/student/standard"
                        className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-text-secondary hover:text-text-primary hover:bg-surface-alt transition-all"
                        onClick={() => setIsProfileOpen(false)}
                      >
                        <Settings className="w-4 h-4 text-brand-primary" /> Change Standard
                      </Link>
                      <hr className="border-border-subtle my-1" />
                      <button
                        onClick={logout}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-danger hover:bg-danger-soft transition-all font-medium"
                      >
                        <LogOut className="w-4 h-4" /> Logout
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="hidden lg:flex items-center gap-2">
                <Link to="/login" className="text-sm font-medium text-text-secondary hover:text-text-primary px-3.5 py-2 hover:bg-surface-alt rounded-xl transition-all">
                  Log In
                </Link>
                <Link to="/register" className="btn-primary text-sm py-2 px-4">
                  Get Started
                </Link>
              </div>
            )}

            {/* Mobile menu button */}
            <button
              type="button"
              className="lg:hidden w-10 h-10 inline-flex items-center justify-center text-text-secondary hover:text-text-primary rounded-xl transition-all"
              onClick={() => setIsMobileOpen(!isMobileOpen)}
              aria-label={isMobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={isMobileOpen}
              aria-controls="public-mobile-menu"
            >
              {isMobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {isMobileOpen && (
          <div id="public-mobile-menu" className="lg:hidden max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain bg-surface border border-border-subtle rounded-2xl mx-0 mt-2 mb-4 p-4 shadow-xl animate-slide-down">
            {navLinks.map(link => (
              <Link
                key={link.label}
                to={link.href}
                className="flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] text-text-secondary hover:text-text-primary hover:bg-surface-alt rounded-xl transition-all text-sm font-medium"
                onClick={() => setIsMobileOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            <div className="sm:hidden flex items-center justify-between px-4 py-2 mt-1 border-t border-border-subtle pt-3">
              <span className="text-sm font-medium text-text-secondary">Theme</span>
              <ThemeToggle showLabel />
            </div>
            {COURSES_ENABLED && <div className="pt-3 border-t border-border-subtle mt-2">
              <form onSubmit={handleSearch} className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search courses..."
                  className="input-field text-sm py-2 flex-1"
                />
                <button type="submit" className="btn-primary py-2 px-3"><Search className="w-4 h-4" /></button>
              </form>
            </div>}

            {!user && (
              <div className="flex items-center gap-2 pt-3 border-t border-border-subtle mt-2">
                <Link
                  to="/login"
                  className="flex-1 text-center text-sm font-medium text-text-secondary hover:text-text-primary px-3.5 py-2.5 hover:bg-surface-alt rounded-xl transition-all"
                  onClick={() => setIsMobileOpen(false)}
                >
                  Log In
                </Link>
                <Link
                  to="/register"
                  className="flex-1 btn-primary text-sm py-2.5 px-4 text-center"
                  onClick={() => setIsMobileOpen(false)}
                >
                  Get Started
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </nav>
  );
};

export default Navbar;
