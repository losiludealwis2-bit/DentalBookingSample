import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { AdminPortal } from './components/AdminPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PatientPortal } from './components/PatientPortal';
import { AppView, TopNav } from './components/TopNav';
import { ADMIN_EMAILS, CLINIC_INFO, DEFAULT_DENTISTS } from './data/clinicDefaults';
import {
  connectWorkspace,
  db,
  getAccessToken,
  googleSignIn,
  handleFirestoreError,
  initAuth,
  logout,
  OperationType,
} from './lib/firebase';
import {
  buildBookingEmailBody,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  formatSlotId,
  sendGmailMessage,
} from './lib/workspace';
import {
  BLUEPRINT_CONSTRAINTS,
  Booking,
  DentalService,
  Dentist,
  NotificationLog,
  SlotLock,
} from './types/clinic';

function makeId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${raw}`;
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('patient');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [dbDentists, setDbDentists] = useState<Dentist[]>([]);
  const [dentistsLoaded, setDentistsLoaded] = useState(false);
  const [slotsMap, setSlotsMap] = useState<Record<string, SlotLock>>({});
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [clinicNotificationEmail, setClinicNotificationEmail] = useState<string>(
    CLINIC_INFO.defaultClinicNotificationEmail
  );

  const isAdmin = useMemo(() => {
    if (!user?.email || !user.emailVerified) return false;
    return (ADMIN_EMAILS as readonly string[]).includes(user.email.toLowerCase());
  }, [user]);

  const dentists = useMemo(
    () => (dbDentists.length > 0 ? dbDentists : DEFAULT_DENTISTS),
    [dbDentists]
  );

  // 1. Auth listener
  useEffect(() => {
    const unsub = initAuth((nextUser, token) => {
      setUser(nextUser);
      setWorkspaceToken(token || getAccessToken());
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // 2. Real-time Dentist directory listener (public clinic metadata, zero PII)
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'dentists'),
      (snap) => {
        const list: Dentist[] = [];
        snap.forEach((d) => list.push(d.data() as Dentist));
        list.sort((a, b) => a.suite.localeCompare(b.suite));
        setDbDentists(list);
        setDentistsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'dentists');
      }
    );
    return () => unsub();
  }, []);

  // 3. Auto-seed dentists when an admin signs in and Firestore dentists collection is empty
  useEffect(() => {
    if (!authReady || !isAdmin || !dentistsLoaded || dbDentists.length > 0) return;

    const seed = async () => {
      try {
        const batch = writeBatch(db);
        for (const dentist of DEFAULT_DENTISTS) {
          const ref = doc(db, 'dentists', dentist.id);
          batch.set(ref, {
            ...dentist,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'dentists');
      }
    };
    void seed();
  }, [authReady, isAdmin, dentistsLoaded, dbDentists.length]);

  // 4. Real-time Slot Locks listener (zero PII)
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'slots'),
      (snap) => {
        const next: Record<string, SlotLock> = {};
        snap.forEach((docSnap) => {
          const data = docSnap.data() as SlotLock;
          next[data.slotId] = data;
        });
        setSlotsMap(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'slots');
      }
    );
    return () => unsub();
  }, []);

  // 5. Real-time Bookings listener (authenticated only: owner or admin)
  useEffect(() => {
    if (!authReady || !user) {
      setBookings([]);
      setBookingsLoading(false);
      return;
    }

    setBookingsLoading(true);
    const bookingsQuery = isAdmin
      ? collection(db, 'bookings')
      : query(collection(db, 'bookings'), where('patientUid', '==', user.uid));

    const unsub = onSnapshot(
      bookingsQuery,
      (snap) => {
        const list: Booking[] = [];
        snap.forEach((d) => list.push(d.data() as Booking));
        list.sort((a, b) => {
          const cmp = `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`);
          return cmp;
        });
        setBookings(list);
        setBookingsLoading(false);
      },
      (error) => {
        setBookingsLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'bookings');
      }
    );
    return () => unsub();
  }, [authReady, user, isAdmin]);

  // 6. Real-time Notification Dispatch Log listener (authenticated only)
  useEffect(() => {
    if (!authReady || !user) {
      setNotifications([]);
      return;
    }

    const notifQuery = isAdmin
      ? collection(db, 'notifications')
      : query(collection(db, 'notifications'), where('patientUid', '==', user.uid));

    const unsub = onSnapshot(
      notifQuery,
      (snap) => {
        const list: NotificationLog[] = [];
        snap.forEach((d) => list.push(d.data() as NotificationLog));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setNotifications(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      }
    );
    return () => unsub();
  }, [authReady, user, isAdmin]);

  const handleSignIn = useCallback(async () => {
    setIsSigningIn(true);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setWorkspaceToken(res.accessToken);
    } catch (error) {
      console.error('Google sign-in failed:', error);
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleConnectWorkspace = useCallback(async () => {
    setIsSigningIn(true);
    try {
      const token = await connectWorkspace();
      setWorkspaceToken(token);
    } catch (error) {
      console.error('Google Workspace connection failed:', error);
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await logout();
    setUser(null);
    setWorkspaceToken(null);
    setActiveView('patient');
  }, []);

  const recordNotificationLog = useCallback(
    async (entry: Omit<NotificationLog, 'id' | 'createdAt'>) => {
      const id = makeId('ntf');
      try {
        await setDoc(doc(db, 'notifications', id), {
          id,
          bookingId: entry.bookingId,
          patientUid: entry.patientUid,
          recipientRole: entry.recipientRole,
          recipientEmail: entry.recipientEmail.slice(0, 150),
          channel: entry.channel,
          subject: entry.subject.slice(0, BLUEPRINT_CONSTRAINTS.maxLength.subject),
          status: entry.status,
          externalId: entry.externalId.slice(0, 200),
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
      }
    },
    []
  );

  const handleCreateBooking = useCallback(
    async (input: {
      dentist: Dentist;
      service: DentalService;
      date: string;
      time: string;
      patientName: string;
      patientEmail: string;
      patientPhone: string;
      notes: string;
      sendEmailNotice: boolean;
      syncGoogleCalendar: boolean;
    }): Promise<Booking> => {
      if (!user) throw new Error('You must sign in with Google to book an appointment.');

      const bookingId = makeId('bk');
      const slotId = formatSlotId(input.dentist.id, input.date, input.time);

      const bookingPayload = {
        id: bookingId,
        slotId,
        dentistId: input.dentist.id,
        dentistName: input.dentist.name.slice(0, BLUEPRINT_CONSTRAINTS.maxLength.dentistName),
        serviceId: input.service.id,
        serviceName: input.service.name.slice(0, BLUEPRINT_CONSTRAINTS.maxLength.serviceName),
        durationMins: input.service.durationMins,
        date: input.date,
        time: input.time,
        patientUid: user.uid,
        patientName: input.patientName.slice(0, BLUEPRINT_CONSTRAINTS.maxLength.patientName),
        patientEmail: input.patientEmail.slice(0, BLUEPRINT_CONSTRAINTS.maxLength.patientEmail),
        patientPhone: input.patientPhone.slice(0, BLUEPRINT_CONSTRAINTS.maxLength.patientPhone),
        notes: input.notes.slice(0, BLUEPRINT_CONSTRAINTS.maxLength.notes),
        status: 'pending' as const,
        calendarEventId: '',
        calendarSynced: false,
        emailNotified: false,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'slots', slotId), {
        slotId,
        dentistId: input.dentist.id,
        date: input.date,
        time: input.time,
        status: 'booked',
        bookingId,
        bookedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'bookings', bookingId), {
        ...bookingPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `bookings/${bookingId}`);
      }

      let calendarEventId = '';
      let calendarSynced = false;
      let emailNotified = false;
      const token = workspaceToken || getAccessToken();

      if (token && input.syncGoogleCalendar) {
        try {
          const event = await createGoogleCalendarEvent({
            accessToken: token,
            booking: bookingPayload,
            dentist: input.dentist,
            clinicEmail: clinicNotificationEmail,
          });
          calendarEventId = (event.id || '').slice(
            0,
            BLUEPRINT_CONSTRAINTS.maxLength.calendarEventId
          );
          calendarSynced = true;
          await recordNotificationLog({
            bookingId,
            patientUid: user.uid,
            recipientRole: 'both',
            recipientEmail: `${input.patientEmail}, ${clinicNotificationEmail}`,
            channel: 'calendar',
            subject: `Calendar Invite: ${input.service.name} (${input.date} ${input.time})`,
            status: 'sent',
            externalId: calendarEventId,
          });
        } catch (err) {
          console.error('Google Calendar invite failed:', err);
          await recordNotificationLog({
            bookingId,
            patientUid: user.uid,
            recipientRole: 'both',
            recipientEmail: input.patientEmail,
            channel: 'calendar',
            subject: `Calendar Invite: ${input.service.name}`,
            status: 'failed',
            externalId: '',
          });
        }
      }

      if (token && input.sendEmailNotice) {
        const { subject, body } = buildBookingEmailBody({
          booking: bookingPayload,
          dentist: input.dentist,
          kind: 'booked',
        });
        try {
          const sent = await sendGmailMessage({
            accessToken: token,
            to: input.patientEmail,
            cc: clinicNotificationEmail,
            subject,
            bodyText: body,
          });
          emailNotified = true;
          await recordNotificationLog({
            bookingId,
            patientUid: user.uid,
            recipientRole: 'both',
            recipientEmail: `${input.patientEmail}, ${clinicNotificationEmail}`,
            channel: 'gmail',
            subject,
            status: 'sent',
            externalId: sent.id || '',
          });
        } catch (err) {
          console.error('Gmail notification failed:', err);
          await recordNotificationLog({
            bookingId,
            patientUid: user.uid,
            recipientRole: 'both',
            recipientEmail: input.patientEmail,
            channel: 'gmail',
            subject,
            status: 'failed',
            externalId: '',
          });
        }
      }

      if (calendarSynced || emailNotified) {
        try {
          await updateDoc(doc(db, 'bookings', bookingId), {
            calendarEventId,
            calendarSynced,
            emailNotified,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `bookings/${bookingId}`);
        }
      }

      return {
        ...bookingPayload,
        calendarEventId,
        calendarSynced,
        emailNotified,
      };
    },
    [user, workspaceToken, clinicNotificationEmail, recordNotificationLog]
  );

  const handleSyncCalendarForBooking = useCallback(
    async (booking: Booking) => {
      const token = workspaceToken || getAccessToken();
      if (!token) {
        throw new Error('Please sign in with Google to authorize Calendar access.');
      }
      const dentist = dentists.find((d) => d.id === booking.dentistId);
      const event = await createGoogleCalendarEvent({
        accessToken: token,
        booking,
        dentist,
        clinicEmail: clinicNotificationEmail,
      });
      const eventId = (event.id || '').slice(0, BLUEPRINT_CONSTRAINTS.maxLength.calendarEventId);

      try {
        await updateDoc(doc(db, 'bookings', booking.id), {
          calendarEventId: eventId,
          calendarSynced: true,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
      }

      await recordNotificationLog({
        bookingId: booking.id,
        patientUid: booking.patientUid,
        recipientRole: 'both',
        recipientEmail: `${booking.patientEmail}, ${clinicNotificationEmail}`,
        channel: 'calendar',
        subject: `Calendar Invite: ${booking.serviceName} (${booking.date} ${booking.time})`,
        status: 'sent',
        externalId: eventId,
      });
    },
    [workspaceToken, dentists, clinicNotificationEmail, recordNotificationLog]
  );

  const handleSendEmailForBooking = useCallback(
    async (booking: Booking, kind: 'booked' | 'confirmed' | 'reminder' = 'booked') => {
      const token = workspaceToken || getAccessToken();
      if (!token) {
        throw new Error('Please sign in with Google to authorize Gmail sending.');
      }
      const dentist = dentists.find((d) => d.id === booking.dentistId);
      const { subject, body } = buildBookingEmailBody({
        booking,
        dentist,
        kind,
      });

      const sent = await sendGmailMessage({
        accessToken: token,
        to: booking.patientEmail,
        cc: clinicNotificationEmail,
        subject,
        bodyText: body,
      });

      try {
        await updateDoc(doc(db, 'bookings', booking.id), {
          emailNotified: true,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
      }

      await recordNotificationLog({
        bookingId: booking.id,
        patientUid: booking.patientUid,
        recipientRole: 'both',
        recipientEmail: `${booking.patientEmail}, ${clinicNotificationEmail}`,
        channel: 'gmail',
        subject,
        status: 'sent',
        externalId: sent.id || '',
      });
    },
    [workspaceToken, dentists, clinicNotificationEmail, recordNotificationLog]
  );

  const handleConfirmBooking = useCallback(
    async (booking: Booking, sendWorkspaceUpdates: boolean) => {
      const token = workspaceToken || getAccessToken();
      const dentist = dentists.find((d) => d.id === booking.dentistId);

      let calendarEventId = booking.calendarEventId;
      let calendarSynced = booking.calendarSynced;
      let emailNotified = booking.emailNotified;

      if (sendWorkspaceUpdates && token) {
        if (!calendarSynced) {
          try {
            const event = await createGoogleCalendarEvent({
              accessToken: token,
              booking,
              dentist,
              clinicEmail: clinicNotificationEmail,
            });
            calendarEventId = (event.id || '').slice(
              0,
              BLUEPRINT_CONSTRAINTS.maxLength.calendarEventId
            );
            calendarSynced = true;
            await recordNotificationLog({
              bookingId: booking.id,
              patientUid: booking.patientUid,
              recipientRole: 'both',
              recipientEmail: `${booking.patientEmail}, ${clinicNotificationEmail}`,
              channel: 'calendar',
              subject: `Calendar Invite: ${booking.serviceName} (${booking.date} ${booking.time})`,
              status: 'sent',
              externalId: calendarEventId,
            });
          } catch (err) {
            console.error('Admin confirm calendar sync error:', err);
          }
        }

        const { subject, body } = buildBookingEmailBody({
          booking: { ...booking, status: 'confirmed' },
          dentist,
          kind: 'confirmed',
        });
        try {
          const sent = await sendGmailMessage({
            accessToken: token,
            to: booking.patientEmail,
            cc: clinicNotificationEmail,
            subject,
            bodyText: body,
          });
          emailNotified = true;
          await recordNotificationLog({
            bookingId: booking.id,
            patientUid: booking.patientUid,
            recipientRole: 'both',
            recipientEmail: `${booking.patientEmail}, ${clinicNotificationEmail}`,
            channel: 'gmail',
            subject,
            status: 'sent',
            externalId: sent.id || '',
          });
        } catch (err) {
          console.error('Admin confirm email error:', err);
        }
      }

      try {
        await updateDoc(doc(db, 'bookings', booking.id), {
          status: 'confirmed',
          calendarEventId,
          calendarSynced,
          emailNotified,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
      }
    },
    [workspaceToken, dentists, clinicNotificationEmail, recordNotificationLog]
  );

  const handleCompleteBooking = useCallback(async (booking: Booking) => {
    try {
      await updateDoc(doc(db, 'bookings', booking.id), {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
    }
  }, []);

  const handleCancelBooking = useCallback(
    async (booking: Booking, notifyAndRemoveCalendar: boolean) => {
      const batch = writeBatch(db);
      batch.update(doc(db, 'bookings', booking.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      batch.delete(doc(db, 'slots', booking.slotId));

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
      }

      const token = workspaceToken || getAccessToken();
      if (notifyAndRemoveCalendar && token) {
        if (booking.calendarEventId) {
          try {
            await deleteGoogleCalendarEvent({
              accessToken: token,
              eventId: booking.calendarEventId,
            });
          } catch (err) {
            console.error('Google Calendar event deletion failed:', err);
          }
        }
        const dentist = dentists.find((d) => d.id === booking.dentistId);
        const { subject, body } = buildBookingEmailBody({
          booking: { ...booking, status: 'cancelled' },
          dentist,
          kind: 'cancelled',
        });
        try {
          const sent = await sendGmailMessage({
            accessToken: token,
            to: booking.patientEmail,
            cc: clinicNotificationEmail,
            subject,
            bodyText: body,
          });
          await recordNotificationLog({
            bookingId: booking.id,
            patientUid: booking.patientUid,
            recipientRole: 'both',
            recipientEmail: `${booking.patientEmail}, ${clinicNotificationEmail}`,
            channel: 'gmail',
            subject,
            status: 'sent',
            externalId: sent.id || '',
          });
        } catch (err) {
          console.error('Cancellation Gmail notice failed:', err);
        }
      }
    },
    [workspaceToken, dentists, clinicNotificationEmail, recordNotificationLog]
  );

  const handleToggleBlockSlot = useCallback(
    async (dentist: Dentist, date: string, time: string, currentlyBlocked: boolean) => {
      if (!user) return;
      const slotId = formatSlotId(dentist.id, date, time);
      try {
        if (currentlyBlocked) {
          await deleteDoc(doc(db, 'slots', slotId));
        } else {
          await setDoc(doc(db, 'slots', slotId), {
            slotId,
            dentistId: dentist.id,
            date,
            time,
            status: 'blocked',
            bookingId: '',
            bookedByUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `slots/${slotId}`);
      }
    },
    [user]
  );

  const jumpToSection = useCallback((sectionId: string) => {
    setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  }, []);

  const myBookings = useMemo(() => {
    if (!user) return [];
    return bookings.filter((b) => b.patientUid === user.uid);
  }, [bookings, user]);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <TopNav
          activeView={activeView}
          onSelectView={setActiveView}
          onJumpSection={jumpToSection}
          user={user}
          isSigningIn={isSigningIn}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
        />

        <main className="flex-1">
          {activeView === 'patient' ? (
            <PatientPortal
              dentists={dentists}
              dentistsSeededInDb={dbDentists.length > 0}
              slotsMap={slotsMap}
              myBookings={myBookings}
              bookingsLoading={bookingsLoading}
              user={user}
              hasWorkspaceToken={Boolean(workspaceToken)}
              isSigningIn={isSigningIn}
              onSignIn={handleSignIn}
              onConnectWorkspace={handleConnectWorkspace}
              onCreateBooking={handleCreateBooking}
              onCancelBooking={handleCancelBooking}
              onSyncCalendarForBooking={handleSyncCalendarForBooking}
              onSendEmailForBooking={(booking) => handleSendEmailForBooking(booking, 'booked')}
            />
          ) : (
            <AdminPortal
              user={user}
              isAdmin={isAdmin}
              hasWorkspaceToken={Boolean(workspaceToken)}
              isSigningIn={isSigningIn}
              dentists={dentists}
              slotsMap={slotsMap}
              bookings={bookings}
              bookingsLoading={bookingsLoading}
              notifications={notifications}
              clinicNotificationEmail={clinicNotificationEmail}
              onChangeClinicNotificationEmail={setClinicNotificationEmail}
              onSignIn={handleSignIn}
              onConnectWorkspace={handleConnectWorkspace}
              onReturnToPatient={() => setActiveView('patient')}
              onConfirmBooking={handleConfirmBooking}
              onCompleteBooking={handleCompleteBooking}
              onCancelBooking={handleCancelBooking}
              onSyncCalendarForBooking={handleSyncCalendarForBooking}
              onSendEmailForBooking={(booking, kind) => handleSendEmailForBooking(booking, kind)}
              onToggleBlockSlot={handleToggleBlockSlot}
            />
          )}
        </main>

        <footer className="bg-white border-t border-slate-200 pt-14 pb-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-10 mb-10">
              <div className="space-y-3">
                <span className="font-semibold text-slate-900 tracking-tight text-base block">
                  {CLINIC_INFO.name}
                </span>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Modern, comfortable dental care for the whole family in the heart of Springfield.
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold text-slate-900 text-sm">Navigation</h4>
                <ul className="space-y-2 text-xs text-slate-500">
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('patient');
                        jumpToSection('home');
                      }}
                      className="hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      Home
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('patient');
                        jumpToSection('about');
                      }}
                      className="hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      Meet Dr Morgan
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('patient');
                        jumpToSection('services');
                      }}
                      className="hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      Services
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('patient');
                        jumpToSection('booking-studio');
                      }}
                      className="hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      Book Visit
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setActiveView('admin')}
                      className="hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      Admin Console
                    </button>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold text-slate-900 text-sm">Contact</h4>
                <ul className="space-y-2 text-xs text-slate-500">
                  <li>123 Main Street, Suite 4</li>
                  <li>Springfield, ST 00000</li>
                  <li>
                    <a
                      href="tel:+15550100100"
                      className="hover:text-blue-600 transition-colors tabular-nums"
                    >
                      {CLINIC_INFO.phone}
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold text-slate-900 text-sm">Hours</h4>
                <ul className="space-y-2 text-xs text-slate-500">
                  <li>Mon – Fri: 8am – 5pm</li>
                  <li>Saturday: 9am – 1pm</li>
                  <li>Sunday: Closed</li>
                </ul>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-6 text-center">
              <p className="text-xs text-slate-400">
                © {new Date().getFullYear()} Nordic Dental Care. All rights reserved.
              </p>
            </div>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
