import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Calendar,
  Check,
  Download,
  Lock,
  Mail,
  Search,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { CLINIC_INFO } from '../data/clinicDefaults';
import {
  BLUEPRINT_CONSTRAINTS,
  Booking,
  BookingStatus,
  Dentist,
  NotificationLog,
  SlotLock,
} from '../types/clinic';
import {
  downloadIcsFile,
  formatHumanDate,
  formatSlotId,
  generateTimeSlotsForDentist,
  getDayOfWeek,
  getUpcomingDates,
} from '../lib/workspace';
import { ConfirmDialog, ConfirmDialogProps } from './ConfirmDialog';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AdminPortalProps {
  user: User | null;
  isAdmin: boolean;
  hasWorkspaceToken: boolean;
  isSigningIn: boolean;
  dentists: Dentist[];
  slotsMap: Record<string, SlotLock>;
  bookings: Booking[];
  bookingsLoading: boolean;
  notifications: NotificationLog[];
  clinicNotificationEmail: string;
  onChangeClinicNotificationEmail: (email: string) => void;
  onSignIn: () => Promise<void>;
  onConnectWorkspace: () => Promise<void>;
  onReturnToPatient: () => void;
  onConfirmBooking: (booking: Booking, sendWorkspaceUpdates: boolean) => Promise<void>;
  onCompleteBooking: (booking: Booking) => Promise<void>;
  onCancelBooking: (booking: Booking, notifyAndRemoveCalendar: boolean) => Promise<void>;
  onSyncCalendarForBooking: (booking: Booking) => Promise<void>;
  onSendEmailForBooking: (booking: Booking, kind: 'confirmed' | 'reminder') => Promise<void>;
  onToggleBlockSlot: (
    dentist: Dentist,
    date: string,
    time: string,
    currentlyBlocked: boolean
  ) => Promise<void>;
}

type AdminTab = 'bookings' | 'schedule' | 'notifications';

const STATUS_STYLE: Record<BookingStatus, string> = {
  pending: 'text-amber-700',
  confirmed: 'text-emerald-700',
  completed: 'text-slate-600',
  cancelled: 'text-rose-700',
};

const STATUS_LABEL: Record<BookingStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const AdminPortal: React.FC<AdminPortalProps> = ({
  user,
  isAdmin,
  hasWorkspaceToken,
  isSigningIn,
  dentists,
  slotsMap,
  bookings,
  bookingsLoading,
  notifications,
  clinicNotificationEmail,
  onChangeClinicNotificationEmail,
  onSignIn,
  onConnectWorkspace,
  onReturnToPatient,
  onConfirmBooking,
  onCompleteBooking,
  onCancelBooking,
  onSyncCalendarForBooking,
  onSendEmailForBooking,
  onToggleBlockSlot,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('bookings');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all');
  const [dentistFilter, setDentistFilter] = useState<string>('all');

  const upcomingDates = useMemo(() => getUpcomingDates(14), []);
  const [scheduleDentistId, setScheduleDentistId] = useState<string>(dentists[0]?.id || '');
  const [scheduleDate, setScheduleDate] = useState<string>(upcomingDates[0]);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [slotBusyKey, setSlotBusyKey] = useState<string | null>(null);

  const [dialogState, setDialogState] = useState<Omit<ConfirmDialogProps, 'onCancel'> | null>(
    null
  );
  const [dialogBusy, setDialogBusy] = useState(false);

  const activeScheduleDentist = useMemo(
    () => dentists.find((d) => d.id === scheduleDentistId) || dentists[0],
    [dentists, scheduleDentistId]
  );

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (dentistFilter !== 'all' && b.dentistId !== dentistFilter) return false;
      if (!q) return true;
      return (
        b.patientName.toLowerCase().includes(q) ||
        b.patientEmail.toLowerCase().includes(q) ||
        b.serviceName.toLowerCase().includes(q) ||
        b.dentistName.toLowerCase().includes(q) ||
        b.date.includes(q)
      );
    });
  }, [bookings, statusFilter, dentistFilter, searchQuery]);

  const metrics = useMemo(() => {
    const total = bookings.length;
    const pending = bookings.filter((b) => b.status === 'pending').length;
    const confirmed = bookings.filter((b) => b.status === 'confirmed').length;
    const synced = bookings.filter((b) => b.calendarSynced && b.emailNotified).length;
    return { total, pending, confirmed, synced };
  }, [bookings]);

  const scheduleSlots = useMemo(() => {
    if (!activeScheduleDentist) return [];
    const dow = getDayOfWeek(scheduleDate);
    if (!activeScheduleDentist.workingDays.includes(dow)) return [];
    return generateTimeSlotsForDentist(activeScheduleDentist).map((time) => {
      const slotId = formatSlotId(activeScheduleDentist.id, scheduleDate, time);
      const lock = slotsMap[slotId];
      const linkedBooking = lock?.bookingId
        ? bookings.find((b) => b.id === lock.bookingId)
        : undefined;
      return { time, slotId, lock, linkedBooking };
    });
  }, [activeScheduleDentist, scheduleDate, slotsMap, bookings]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10">
          <p className="text-xs font-medium text-teal-800 mb-2">Clinic Administration</p>
          <h1 className="text-2xl font-semibold text-slate-900 mb-3">
            Staff sign-in required
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Sign in with an authorized clinic administrator Google account to view patient bookings,
            manage real-time practitioner slots, and dispatch Google Calendar &amp; Gmail
            notifications.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <GoogleSignInButton onClick={() => void onSignIn()} disabled={isSigningIn} />
            <button
              type="button"
              onClick={onReturnToPatient}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              Return to Patient Booking
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10">
          <div className="flex items-center gap-2.5 text-amber-700 mb-3">
            <ShieldAlert className="w-5 h-5" />
            <span className="text-xs font-semibold">Restricted Clinic Area</span>
          </div>
          <h1 className="text-2xl font-semibold text-slate-900 mb-3">
            Administrator privileges required
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            You are currently signed in as{' '}
            <span className="font-medium text-slate-900">{user.email}</span>. Access to the full
            patient ledger and dentist slot blocker is restricted to clinic staff accounts.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onReturnToPatient}
              className="px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              Back to Patient Booking
            </button>
            <button
              type="button"
              onClick={() => void onSignIn()}
              disabled={isSigningIn}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              Switch Google Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const openConfirmBookingDialog = (booking: Booking) => {
    setErrorMessage(null);
    setDialogState({
      open: true,
      title: 'Confirm Appointment & Notify Parties?',
      description: hasWorkspaceToken
        ? 'Confirming this visit will update its status to Confirmed, send a confirmation email via Gmail to both patient and clinic inbox, and create a Google Calendar invitation if not already synced.'
        : 'Confirming this visit will update its status to Confirmed. Connect Google Workspace above to automatically send Gmail confirmations and Google Calendar invites.',
      details: [
        { label: 'Patient', value: `${booking.patientName} (${booking.patientEmail})` },
        { label: 'Practitioner', value: booking.dentistName },
        { label: 'Date & Time', value: `${formatHumanDate(booking.date)} at ${booking.time}` },
        { label: 'Treatment', value: booking.serviceName },
      ],
      confirmLabel: hasWorkspaceToken ? 'Confirm & Send Notices' : 'Confirm Visit',
      tone: 'primary',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          await onConfirmBooking(booking, hasWorkspaceToken);
          setBannerMessage(
            `Confirmed ${booking.patientName}'s appointment on ${formatHumanDate(booking.date)} at ${booking.time}.`
          );
          setDialogState(null);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Failed to confirm booking.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  const openCancelBookingDialog = (booking: Booking) => {
    setErrorMessage(null);
    setDialogState({
      open: true,
      title: 'Cancel Patient Appointment?',
      description: hasWorkspaceToken
        ? 'This will mark the appointment as Cancelled, reopen the chair slot in real time, remove any linked Google Calendar event, and send a cancellation email via Gmail.'
        : 'This will mark the appointment as Cancelled and reopen the chair slot in real time.',
      details: [
        { label: 'Patient', value: `${booking.patientName} (${booking.patientEmail})` },
        { label: 'Practitioner', value: booking.dentistName },
        { label: 'Slot to Release', value: `${formatHumanDate(booking.date)} at ${booking.time}` },
      ],
      confirmLabel: 'Cancel Appointment',
      tone: 'danger',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          await onCancelBooking(booking, hasWorkspaceToken);
          setBannerMessage(
            `Cancelled ${booking.patientName}'s visit and reopened ${booking.time} on ${formatHumanDate(booking.date)}.`
          );
          setDialogState(null);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Failed to cancel booking.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  const openEmailReminderDialog = (booking: Booking) => {
    setErrorMessage(null);
    setDialogState({
      open: true,
      title: 'Send Reminder Email via Gmail?',
      description:
        'Send an appointment reminder email through Gmail to the patient with a copy to the clinic notification inbox.',
      details: [
        { label: 'To', value: booking.patientEmail },
        { label: 'Cc', value: clinicNotificationEmail },
        { label: 'Appointment', value: `${formatHumanDate(booking.date)} at ${booking.time}` },
      ],
      confirmLabel: 'Send Reminder Email',
      tone: 'primary',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          await onSendEmailForBooking(booking, 'reminder');
          setBannerMessage(`Reminder email sent to ${booking.patientEmail}.`);
          setDialogState(null);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Failed to send email.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  const openCalendarInviteDialog = (booking: Booking) => {
    setErrorMessage(null);
    setDialogState({
      open: true,
      title: 'Create Google Calendar Event?',
      description:
        'Create a Google Calendar event for this appointment and send invitations to both the patient and clinic schedule.',
      details: [
        { label: 'Title', value: `${booking.serviceName} — ${booking.dentistName}` },
        { label: 'Time', value: `${formatHumanDate(booking.date)} at ${booking.time}` },
        { label: 'Attendees', value: `${booking.patientEmail}, ${clinicNotificationEmail}` },
      ],
      confirmLabel: 'Create Calendar Event',
      tone: 'primary',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          await onSyncCalendarForBooking(booking);
          setBannerMessage(`Google Calendar event synced for ${booking.patientName}.`);
          setDialogState(null);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Calendar sync failed.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Top Breadcrumb & Workspace Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-8 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Nordic Dental Care / Admin Console
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Clinic Bookings &amp; Chair Availability
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
            <label
              htmlFor="clinic-notify-email"
              className="text-xs text-slate-500 whitespace-nowrap"
            >
              Clinic Notice Inbox:
            </label>
            <input
              id="clinic-notify-email"
              type="email"
              maxLength={BLUEPRINT_CONSTRAINTS.maxLength.patientEmail}
              value={clinicNotificationEmail}
              onChange={(e) => onChangeClinicNotificationEmail(e.target.value)}
              className="text-xs font-medium text-slate-900 bg-transparent focus:outline-none w-48"
            />
          </div>

          {!hasWorkspaceToken && (
            <button
              type="button"
              onClick={() => void onConnectWorkspace()}
              disabled={isSigningIn}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Connect Google Calendar &amp; Gmail
            </button>
          )}
        </div>
      </div>

      {/* 4-Column Flat KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white rounded-xl border mt-8">
        <div className="p-5">
          <p className="text-xs text-slate-500 mb-1">Total Bookings</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {metrics.total}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 mb-1">Pending Confirmation</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-amber-700">
            {metrics.pending}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 mb-1">Confirmed Upcoming</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {metrics.confirmed}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 mb-1">Calendar &amp; Email Synced</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {metrics.synced}
          </p>
        </div>
      </div>

      {bannerMessage && (
        <div className="mt-6 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm text-emerald-950">
            <Check className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-xs font-medium text-emerald-800 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="mt-6 bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 text-sm text-rose-900">
          {errorMessage}
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('bookings')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'bookings'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bookings Ledger ({bookings.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'schedule'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dentist Availability &amp; Blocks
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notifications')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'notifications'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Email &amp; Calendar Log ({notifications.length})
          </button>
        </div>
      </div>

      {/* TAB 1: BOOKINGS LEDGER */}
      {activeTab === 'bookings' && (
        <div className="mt-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search patient, email, dentist, or date (YYYY-MM-DD)"
                className="w-full pl-9 pr-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={dentistFilter}
                onChange={(e) => setDentistFilter(e.target.value)}
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-700"
              >
                <option value="all">All Practitioners</option>
                {dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['all', 'pending', 'confirmed', 'completed', 'cancelled'] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        statusFilter === st
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>

          {bookingsLoading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : filteredBookings.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-semibold text-slate-900 mb-1">
                No matching appointments
              </p>
              <p className="text-xs text-slate-500">
                Appointments booked by patients appear here instantaneously in real time.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4 whitespace-nowrap">Date &amp; Time</th>
                    <th className="py-3 px-4">Patient</th>
                    <th className="py-3 px-4">Practitioner &amp; Treatment</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 whitespace-nowrap">Sync</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredBookings.map((booking) => {
                    const dentist = dentists.find((d) => d.id === booking.dentistId);
                    const isActive =
                      booking.status === 'pending' || booking.status === 'confirmed';

                    return (
                      <tr key={booking.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <div className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                            {booking.date}
                          </div>
                          <div className="font-mono text-xs text-slate-500 tabular-nums">
                            {booking.time} · {booking.durationMins}m
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-medium text-slate-900">{booking.patientName}</div>
                          <div className="text-xs text-slate-500">
                            {booking.patientEmail} ·{' '}
                            <span className="tabular-nums">{booking.patientPhone}</span>
                          </div>
                          {booking.notes && (
                            <div className="text-xs text-slate-600 mt-1 max-w-xs truncate" title={booking.notes}>
                              Note: {booking.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-medium text-slate-900">{booking.dentistName}</div>
                          <div className="text-xs text-slate-500">{booking.serviceName}</div>
                        </td>
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <span className={`text-xs font-semibold ${STATUS_STYLE[booking.status]}`}>
                            {STATUS_LABEL[booking.status]}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-top whitespace-nowrap text-xs text-slate-600">
                          <div>{booking.calendarSynced ? 'Calendar: Yes' : 'Calendar: No'}</div>
                          <div>{booking.emailNotified ? 'Email: Sent' : 'Email: Pending'}</div>
                        </td>
                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {booking.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => openConfirmBookingDialog(booking)}
                                className="px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors cursor-pointer"
                              >
                                Confirm
                              </button>
                            )}
                            {booking.status === 'confirmed' && (
                              <button
                                type="button"
                                onClick={() => void onCompleteBooking(booking)}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                              >
                                Complete
                              </button>
                            )}
                            {isActive && hasWorkspaceToken && !booking.calendarSynced && (
                              <button
                                type="button"
                                onClick={() => openCalendarInviteDialog(booking)}
                                title="Create Google Calendar event"
                                className="p-1.5 text-slate-600 hover:text-teal-800 border border-slate-200 rounded-md transition-colors cursor-pointer"
                              >
                                <Calendar className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isActive && hasWorkspaceToken && (
                              <button
                                type="button"
                                onClick={() => openEmailReminderDialog(booking)}
                                title="Send reminder email via Gmail"
                                className="p-1.5 text-slate-600 hover:text-teal-800 border border-slate-200 rounded-md transition-colors cursor-pointer"
                              >
                                <Mail className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => downloadIcsFile(booking, dentist)}
                              title="Download .ics calendar file"
                              className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md transition-colors cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {isActive && (
                              <button
                                type="button"
                                onClick={() => openCancelBookingDialog(booking)}
                                className="px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DENTIST AVAILABILITY & BLOCKS */}
      {activeTab === 'schedule' && (
        <div className="mt-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Real-Time Chair &amp; Block Manager
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Block or unblock individual slots. Changes synchronize instantaneously to the
                patient booking grid.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={activeScheduleDentist?.id || ''}
                onChange={(e) => setScheduleDentistId(e.target.value)}
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800"
              >
                {dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.suite})
                  </option>
                ))}
              </select>

              <select
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                className="px-3 py-2 text-xs font-mono font-medium bg-white border border-slate-200 rounded-lg text-slate-800 tabular-nums"
              >
                {upcomingDates.map((d) => (
                  <option key={d} value={d}>
                    {d} · {formatHumanDate(d)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!activeScheduleDentist ? (
            <p className="py-10 text-center text-sm text-slate-500">No practitioners available.</p>
          ) : scheduleSlots.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              {activeScheduleDentist.name} does not have clinic hours on{' '}
              {formatHumanDate(scheduleDate)}.
            </p>
          ) : (
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {scheduleSlots.map(({ time, slotId, lock, linkedBooking }) => {
                const isBooked = lock?.status === 'booked';
                const isBlocked = lock?.status === 'blocked';
                const isBusy = slotBusyKey === slotId;

                return (
                  <div
                    key={slotId}
                    className={`p-4 rounded-lg border flex flex-col justify-between gap-3 ${
                      isBooked
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : isBlocked
                        ? 'border-rose-200 bg-rose-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {time}
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            isBooked
                              ? 'text-emerald-700'
                              : isBlocked
                              ? 'text-rose-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {isBooked ? 'Booked' : isBlocked ? 'Blocked' : 'Available'}
                        </span>
                      </div>
                      {isBooked && linkedBooking && (
                        <p className="text-xs text-slate-700 truncate">
                          {linkedBooking.patientName} · {linkedBooking.serviceName}
                        </p>
                      )}
                      {isBlocked && (
                        <p className="text-xs text-rose-700">Held by clinic admin</p>
                      )}
                      {!lock && (
                        <p className="text-xs text-slate-500">Open for patient booking</p>
                      )}
                    </div>

                    {!isBooked && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setSlotBusyKey(slotId);
                          try {
                            await onToggleBlockSlot(
                              activeScheduleDentist,
                              scheduleDate,
                              time,
                              isBlocked
                            );
                          } catch (err) {
                            setErrorMessage(
                              err instanceof Error ? err.message : 'Unable to update slot.'
                            );
                          } finally {
                            setSlotBusyKey(null);
                          }
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                          isBlocked
                            ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                            : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                        }`}
                      >
                        {isBlocked ? (
                          <>
                            <Unlock className="w-3.5 h-3.5" />
                            {isBusy ? 'Updating...' : 'Unblock Slot'}
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            {isBusy ? 'Updating...' : 'Block Slot'}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: EMAIL & CALENDAR DISPATCH LOG */}
      {activeTab === 'notifications' && (
        <div className="mt-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {notifications.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-semibold text-slate-900 mb-1">
                No notification dispatches recorded yet
              </p>
              <p className="text-xs text-slate-500">
                Gmail confirmations, Google Calendar invites, and .ics exports will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Channel</th>
                    <th className="py-3 px-4">Recipient</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Booking Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {notifications.map((n) => (
                    <tr key={n.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono uppercase text-slate-700">{n.channel}</td>
                      <td className="py-3 px-4 text-slate-900 font-medium">{n.recipientEmail}</td>
                      <td className="py-3 px-4 text-slate-600 capitalize">{n.recipientRole}</td>
                      <td className="py-3 px-4 text-slate-800">{n.subject}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold capitalize ${
                            n.status === 'sent'
                              ? 'text-emerald-700'
                              : n.status === 'failed'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {n.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                        {n.bookingId}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(dialogState?.open)}
        title={dialogState?.title || ''}
        description={dialogState?.description || ''}
        details={dialogState?.details}
        confirmLabel={dialogState?.confirmLabel || 'Confirm'}
        tone={dialogState?.tone || 'primary'}
        busy={dialogBusy}
        onConfirm={() => {
          if (dialogState?.onConfirm) void dialogState.onConfirm();
        }}
        onCancel={() => {
          if (!dialogBusy) setDialogState(null);
        }}
      />
    </div>
  );
};
