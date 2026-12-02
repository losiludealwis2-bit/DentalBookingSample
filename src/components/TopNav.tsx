import React from 'react';
import { User } from 'firebase/auth';
import { GoogleSignInButton } from './GoogleSignInButton';

export type AppView = 'patient' | 'admin';

interface TopNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onJumpSection: (sectionId: string) => void;
  user: User | null;
  isSigningIn: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeView,
  onSelectView,
  onJumpSection,
  user,
  isSigningIn,
  onSignIn,
  onSignOut,
}) => {
  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('patient');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Nordic Dental Care
        </a>

        {/* Zone 2: Concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => {
              onSelectView('patient');
              onJumpSection('about');
            }}
            className="py-1 hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Meet Dr Morgan
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectView('patient');
              onJumpSection('services');
            }}
            className="py-1 hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Services
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectView('patient');
              onJumpSection('booking-studio');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer hover:text-blue-600 ${
              activeView === 'patient' ? 'text-slate-900' : ''
            }`}
          >
            Book Visit
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectView('patient');
              onJumpSection('my-visits');
            }}
            className="py-1 hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            My Visits
          </button>
          <button
            type="button"
            onClick={() => onSelectView('admin')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'admin'
                ? 'text-blue-600 underline underline-offset-4'
                : 'hover:text-blue-600'
            }`}
          >
            Admin Console
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Signed in as ${user.email || user.displayName || 'User'}`}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign out ({user.displayName?.split(' ')[0] || 'Account'})
            </button>
          ) : (
            <GoogleSignInButton onClick={onSignIn} disabled={isSigningIn} />
          )}
        </div>
      </div>

      {/* Compact mobile navigation strip */}
      <nav className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center justify-between gap-2 text-xs font-medium text-slate-600 overflow-x-auto">
        <button
          type="button"
          onClick={() => {
            onSelectView('patient');
            onJumpSection('about');
          }}
          className="whitespace-nowrap shrink-0 py-1 px-2 rounded hover:text-blue-600 cursor-pointer"
        >
          About
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectView('patient');
            onJumpSection('services');
          }}
          className="whitespace-nowrap shrink-0 py-1 px-2 rounded hover:text-blue-600 cursor-pointer"
        >
          Services
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectView('patient');
            onJumpSection('booking-studio');
          }}
          className="whitespace-nowrap shrink-0 py-1 px-2 rounded hover:text-blue-600 cursor-pointer"
        >
          Book Visit
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectView('patient');
            onJumpSection('my-visits');
          }}
          className="whitespace-nowrap shrink-0 py-1 px-2 rounded hover:text-blue-600 cursor-pointer"
        >
          My Visits
        </button>
        <button
          type="button"
          onClick={() => onSelectView('admin')}
          className={`whitespace-nowrap shrink-0 py-1 px-2 rounded cursor-pointer ${
            activeView === 'admin' ? 'text-blue-600 font-semibold' : 'hover:text-blue-600'
          }`}
        >
          Admin
        </button>
      </nav>
    </header>
  );
};
