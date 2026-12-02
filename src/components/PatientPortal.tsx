import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  Award,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  HeartHandshake,
  HelpCircle,
  Mail,
  MapPin,
  Phone,
  Smile,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import { CLINIC_INFO, DENTAL_SERVICES, getDentistEmail } from '../data/clinicDefaults';
import {
  BLUEPRINT_CONSTRAINTS,
  Booking,
  DentalService,
  Dentist,
  SlotLock,
} from '../types/clinic';
import {
  buildGoogleCalendarTemplateUrl,
  downloadIcsFile,
  formatHumanDate,
  formatShortDay,
  formatSlotId,
  generateTimeSlotsForDentist,
  getDayOfWeek,
  getUpcomingDates,
  isPastSlotToday,
} from '../lib/workspace';
import { ConfirmDialog, ConfirmDialogProps } from './ConfirmDialog';
import { GoogleSignInButton } from './GoogleSignInButton';

interface PatientPortalProps {
  dentists: Dentist[];
  dentistsSeededInDb: boolean;
  slotsMap: Record<string, SlotLock>;
  myBookings: Booking[];
  bookingsLoading: boolean;
  user: User | null;
  hasWorkspaceToken: boolean;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
  onConnectWorkspace: () => Promise<void>;
  onCreateBooking: (input: {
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
  }) => Promise<Booking>;
  onCancelBooking: (booking: Booking, notifyAndRemoveCalendar: boolean) => Promise<void>;
  onSyncCalendarForBooking: (booking: Booking) => Promise<void>;
  onSendEmailForBooking: (booking: Booking) => Promise<void>;
}

const STATUS_LABEL: Record<Booking['status'], string> = {
  pending: 'Pending Confirmation',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const STATUS_STYLE: Record<Booking['status'], string> = {
  pending: 'text-amber-700',
  confirmed: 'text-emerald-700',
  completed: 'text-slate-600',
  cancelled: 'text-rose-700',
};

const OPERATING_HOURS = [
  { day: 'Monday', hours: '8am – 5pm', closed: false },
  { day: 'Tuesday', hours: '8am – 5pm', closed: false },
  { day: 'Wednesday', hours: '8am – 5pm', closed: false },
  { day: 'Thursday', hours: '8am – 5pm', closed: false },
  { day: 'Friday', hours: '8am – 5pm', closed: false },
  { day: 'Saturday', hours: '9am – 1pm', closed: false },
  { day: 'Sunday', hours: 'Closed', closed: true },
] as const;

const FAQ_ITEMS = [
  {
    q: 'Why do regular dental visits matter?',
    a: 'Regular visits help detect issues early, prevent gum disease, and maintain overall oral hygiene through professional cleaning.',
  },
  {
    q: 'How can I prevent cavities?',
    a: 'Brush twice daily, floss regularly, reduce sugar intake, and keep up with your six-monthly check-ups.',
  },
  {
    q: 'Why does the dentist take X-rays?',
    a: "X-rays let us see problems between teeth and under the gums that aren't visible to the naked eye.",
  },
  {
    q: 'Can I bring my pet with me?',
    a: 'For hygiene and safety reasons, pets are generally not allowed in the treatment area, but exceptions apply for service animals.',
  },
] as const;

export const PatientPortal: React.FC<PatientPortalProps> = ({
  dentists,
  dentistsSeededInDb,
  slotsMap,
  myBookings,
  bookingsLoading,
  user,
  hasWorkspaceToken,
  isSigningIn,
  onSignIn,
  onConnectWorkspace,
  onCreateBooking,
  onCancelBooking,
  onSyncCalendarForBooking,
  onSendEmailForBooking,
}) => {
  const activeDentists = useMemo(() => dentists.filter((d) => d.active), [dentists]);
  const upcomingDates = useMemo(() => getUpcomingDates(14), []);

  const [selectedServiceId, setSelectedServiceId] = useState<string>(DENTAL_SERVICES[0].id);
  const [selectedDentistId, setSelectedDentistId] = useState<string>(
    activeDentists[0]?.id || ''
  );
  const [selectedDate, setSelectedDate] = useState<string>(upcomingDates[0]);
  const [selectedTime, setSelectedTime] = useState<string>('');

  const [patientName, setPatientName] = useState('');
  const [patientEmail, setPatientEmail] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [sendEmailNotice, setSendEmailNotice] = useState(true);
  const [syncGoogleCalendar, setSyncGoogleCalendar] = useState(true);

  const [formError, setFormError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [latestBooking, setLatestBooking] = useState<Booking | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [suiteImgFailed, setSuiteImgFailed] = useState(false);
  const [failedDentistImages, setFailedDentistImages] = useState<Record<string, boolean>>({});

  const [dialogState, setDialogState] = useState<Omit<ConfirmDialogProps, 'onCancel'> | null>(
    null
  );
  const [dialogBusy, setDialogBusy] = useState(false);

  useEffect(() => {
    if (!selectedDentistId && activeDentists.length > 0) {
      setSelectedDentistId(activeDentists[0].id);
    }
  }, [activeDentists, selectedDentistId]);

  useEffect(() => {
    if (user) {
      if (!patientName && user.displayName) setPatientName(user.displayName);
      if (!patientEmail && user.email) setPatientEmail(user.email);
    }
  }, [user, patientName, patientEmail]);

  const selectedService = useMemo(
    () => DENTAL_SERVICES.find((s) => s.id === selectedServiceId) || DENTAL_SERVICES[0],
    [selectedServiceId]
  );

  const selectedDentist = useMemo(
    () => activeDentists.find((d) => d.id === selectedDentistId) || activeDentists[0],
    [activeDentists, selectedDentistId]
  );

  useEffect(() => {
    if (!selectedDentist) return;
    const dow = getDayOfWeek(selectedDate);
    if (!selectedDentist.workingDays.includes(dow)) {
      const nextWorking = upcomingDates.find((d) =>
        selectedDentist.workingDays.includes(getDayOfWeek(d))
      );
      if (nextWorking) setSelectedDate(nextWorking);
    }
    setSelectedTime('');
  }, [selectedDentist, upcomingDates]);

  const dentistTimeSlots = useMemo(() => {
    if (!selectedDentist) return [];
    const dow = getDayOfWeek(selectedDate);
    if (!selectedDentist.workingDays.includes(dow)) return [];

    return generateTimeSlotsForDentist(selectedDentist).map((time) => {
      const slotId = formatSlotId(selectedDentist.id, selectedDate, time);
      const lock = slotsMap[slotId];
      const past = isPastSlotToday(selectedDate, time);
      const state: 'available' | 'booked' | 'blocked' | 'past' = lock
        ? lock.status
        : past
        ? 'past'
        : 'available';
      return { time, slotId, state };
    });
  }, [selectedDentist, selectedDate, slotsMap]);

  const openSlotsCountByDentist = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of activeDentists) {
      const dow = getDayOfWeek(selectedDate);
      if (!d.workingDays.includes(dow)) {
        counts[d.id] = 0;
        continue;
      }
      const all = generateTimeSlotsForDentist(d);
      counts[d.id] = all.filter((t) => {
        const sid = formatSlotId(d.id, selectedDate, t);
        return !slotsMap[sid] && !isPastSlotToday(selectedDate, t);
      }).length;
    }
    return counts;
  }, [activeDentists, selectedDate, slotsMap]);

  useEffect(() => {
    if (selectedTime) {
      const stillOpen = dentistTimeSlots.find(
        (s) => s.time === selectedTime && s.state === 'available'
      );
      if (!stillOpen) {
        setSelectedTime('');
      }
    }
  }, [dentistTimeSlots, selectedTime]);

  const jumpToBookingWithService = (serviceId?: string, dentistId?: string) => {
    if (serviceId) setSelectedServiceId(serviceId);
    if (dentistId) setSelectedDentistId(dentistId);
    document.getElementById('booking-studio')?.scrollIntoView({ behavior: 'smooth' });
  };

  const validateBookingForm = (): string | null => {
    if (!selectedDentist) return 'Please select a practicing dentist.';
    if (!selectedTime) return 'Please select an available appointment time slot.';
    const trimmedName = patientName.trim();
    const trimmedEmail = patientEmail.trim();
    const trimmedPhone = patientPhone.trim();
    const trimmedNotes = notes.trim();

    if (trimmedName.length < 2 || trimmedName.length > BLUEPRINT_CONSTRAINTS.maxLength.patientName) {
      return 'Please enter your full name (2 to 100 characters).';
    }
    if (
      !BLUEPRINT_CONSTRAINTS.emailPattern.test(trimmedEmail) ||
      trimmedEmail.length > BLUEPRINT_CONSTRAINTS.maxLength.patientEmail
    ) {
      return 'Please enter a valid email address for appointment confirmation.';
    }
    if (trimmedPhone.length < 6 || trimmedPhone.length > BLUEPRINT_CONSTRAINTS.maxLength.patientPhone) {
      return 'Please enter a valid contact phone number (6 to 30 characters).';
    }
    if (trimmedNotes.length > BLUEPRINT_CONSTRAINTS.maxLength.notes) {
      return 'Visit notes must be 500 characters or fewer.';
    }
    return null;
  };

  const handleRequestBooking = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setActionBanner(null);

    const validationErr = validateBookingForm();
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    if (!user) {
      setFormError(
        'Please sign in with Google below so we can verify your account and send calendar & email notifications.'
      );
      return;
    }

    if (!dentistsSeededInDb) {
      setFormError(
        'Clinic practitioner roster is initializing. An administrator must sign in once to finalize the live roster.'
      );
      return;
    }

    const dentist = selectedDentist!;
    const dentistEmail = getDentistEmail(dentist);

    setDialogState({
      open: true,
      title: 'Confirm Appointment & Notifications',
      description:
        hasWorkspaceToken && (sendEmailNotice || syncGoogleCalendar)
          ? 'Review your visit details below. Confirming will reserve this slot in real time, create a Google Calendar invitation for both parties, and send confirmation emails via Gmail.'
          : 'Review your visit details below. Confirming will reserve this chair slot in real time and record your appointment with Nordic Dental Care.',
      details: [
        {
          label: 'Treatment',
          value: `${selectedService.name} (${selectedService.durationMins} min)`,
        },
        { label: 'Practitioner', value: `${dentist.name} · ${dentist.suite}` },
        { label: 'Date & Time', value: `${formatHumanDate(selectedDate)} at ${selectedTime}` },
        { label: 'Patient', value: `${patientName.trim()} (${patientEmail.trim()})` },
        {
          label: 'Calendar & Email',
          value: hasWorkspaceToken
            ? [
                syncGoogleCalendar ? 'Google Calendar invite' : null,
                sendEmailNotice ? `Gmail to patient & ${dentistEmail}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Manual .ics download only'
            : 'Available via .ics download (connect Google Calendar & Gmail for direct sync)',
        },
      ],
      confirmLabel: 'Confirm & Book Visit',
      tone: 'primary',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          const created = await onCreateBooking({
            dentist,
            service: selectedService,
            date: selectedDate,
            time: selectedTime,
            patientName: patientName.trim(),
            patientEmail: patientEmail.trim(),
            patientPhone: patientPhone.trim(),
            notes: notes.trim(),
            sendEmailNotice,
            syncGoogleCalendar,
          });
          setLatestBooking(created);
          setSelectedTime('');
          setNotes('');
          setActionBanner(
            `Appointment booked for ${formatHumanDate(created.date)} at ${created.time} with ${created.dentistName}.`
          );
          setDialogState(null);
        } catch (err) {
          setFormError(err instanceof Error ? err.message : 'Could not complete booking.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  const openCancelDialog = (booking: Booking) => {
    setDialogState({
      open: true,
      title: 'Cancel Dental Appointment?',
      description: hasWorkspaceToken
        ? 'Cancelling will release this time slot immediately for other patients, update any linked Google Calendar event, and send a cancellation email notice.'
        : 'Cancelling will release this time slot immediately for other patients.',
      details: [
        { label: 'Treatment', value: booking.serviceName },
        { label: 'Practitioner', value: booking.dentistName },
        { label: 'Scheduled Time', value: `${formatHumanDate(booking.date)} at ${booking.time}` },
      ],
      confirmLabel: 'Cancel Appointment',
      tone: 'danger',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          await onCancelBooking(booking, hasWorkspaceToken);
          setActionBanner(
            `Cancelled appointment on ${formatHumanDate(booking.date)} at ${booking.time}.`
          );
          setDialogState(null);
        } catch (err) {
          setFormError(err instanceof Error ? err.message : 'Unable to cancel booking.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  const openCalendarSyncDialog = (booking: Booking) => {
    setDialogState({
      open: true,
      title: 'Create Google Calendar Invitation?',
      description:
        'This will create an appointment event on your primary Google Calendar and send a calendar invitation to both the patient and clinic practitioner.',
      details: [
        { label: 'Event', value: `${booking.serviceName} — ${booking.dentistName}` },
        { label: 'Date & Time', value: `${formatHumanDate(booking.date)} at ${booking.time}` },
        { label: 'Attendees', value: `${booking.patientEmail} & Clinic Schedule` },
      ],
      confirmLabel: 'Send Calendar Invite',
      tone: 'primary',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          await onSyncCalendarForBooking(booking);
          setActionBanner(`Google Calendar invite created for ${formatHumanDate(booking.date)}.`);
          setDialogState(null);
        } catch (err) {
          setFormError(err instanceof Error ? err.message : 'Calendar sync failed.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  const openEmailSendDialog = (booking: Booking) => {
    setDialogState({
      open: true,
      title: 'Send Confirmation Email via Gmail?',
      description:
        'This will send an appointment confirmation email through your connected Gmail account to both the patient and the clinic notification inbox.',
      details: [
        { label: 'Recipient', value: booking.patientEmail },
        { label: 'Clinic Copy', value: CLINIC_INFO.defaultClinicNotificationEmail },
        { label: 'Visit', value: `${formatHumanDate(booking.date)} at ${booking.time}` },
      ],
      confirmLabel: 'Send Email Notice',
      tone: 'primary',
      onConfirm: async () => {
        setDialogBusy(true);
        try {
          await onSendEmailForBooking(booking);
          setActionBanner(`Confirmation email sent for ${formatHumanDate(booking.date)}.`);
          setDialogState(null);
        } catch (err) {
          setFormError(err instanceof Error ? err.message : 'Email send failed.');
          setDialogState(null);
        } finally {
          setDialogBusy(false);
        }
      },
    });
  };

  return (
    <div id="home" className="bg-slate-50">
      {/* HERO SECTION (Nordic Dental Care · Family Dentist Dr Morgan) */}
      <section className="pt-12 pb-16 md:pt-16 md:pb-20 bg-gradient-to-b from-blue-50/60 to-white overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid md:grid-cols-2 gap-12 items-center">
          <div className="space-y-6 max-w-2xl">
            <p className="text-xs font-semibold text-blue-700 tracking-wide">
              Nordic Dental Care · Accepting New Patients
            </p>
            <h1 className="text-[clamp(2.35rem,4.5vw,3.75rem)] font-semibold text-slate-900 tracking-tight leading-[1.08] text-balance">
              Family Dentist <br />
              <span className="text-blue-600">Dr Morgan</span>
            </h1>
            <p className="text-lg sm:text-xl text-slate-600 font-normal leading-relaxed">
              Healthy smiles for every age. Experience comfortable, professional dental care
              tailored for your whole family with live online appointment booking.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 pt-2">
              <button
                type="button"
                onClick={() => jumpToBookingWithService()}
                className="inline-flex items-center justify-center gap-2 bg-blue-600 text-white px-7 py-3.5 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <CalendarPlus className="w-4 h-4" />
                Book Online Now
              </button>
              <a
                href="tel:+15550100100"
                className="inline-flex items-center justify-center gap-2 bg-white text-slate-700 border border-slate-200 px-7 py-3.5 rounded-lg text-sm font-medium hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                <Phone className="w-4 h-4" />
                Call {CLINIC_INFO.phone}
              </a>
            </div>
          </div>

          <div className="relative">
            <div className="relative rounded-2xl overflow-hidden shadow-xl shadow-blue-900/10 bg-white aspect-[4/3] flex items-center justify-center border border-slate-200">
              {!heroImgFailed ? (
                <img
                  src={CLINIC_INFO.heroImage}
                  alt="Nordic Dental Care reception and sunlit architectural lounge"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="object-cover w-full h-full"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-blue-50 to-slate-100">
                  <Stethoscope className="w-10 h-10 text-blue-600 mb-3" />
                  <p className="text-sm font-semibold text-slate-900">Nordic Dental Care</p>
                  <p className="text-xs text-slate-500 mt-1">{CLINIC_INFO.address}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* MEET DR MORGAN */}
      <section className="bg-slate-50 pt-20 pb-20" id="about">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-2 gap-12 lg:gap-16 items-center">
            <div className="order-2 md:order-1 relative">
              <div className="relative rounded-2xl shadow-lg border border-slate-200 overflow-hidden bg-white aspect-[4/3]">
                {!suiteImgFailed ? (
                  <img
                    src={CLINIC_INFO.suiteImage}
                    alt="Treatment room at Nordic Dental Care"
                    referrerPolicy="no-referrer"
                    onError={() => setSuiteImgFailed(true)}
                    className="object-cover w-full h-full"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-blue-50 text-blue-600">
                    <Stethoscope className="w-12 h-12" />
                  </div>
                )}
              </div>
              <div className="mt-4 md:mt-0 md:absolute md:-bottom-5 md:-right-5 bg-white p-5 rounded-xl shadow-md max-w-xs border border-slate-200">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <Award className="w-5 h-5 text-amber-500" />
                  <span className="font-semibold text-slate-900 text-sm">10+ Years</span>
                </div>
                <p className="text-xs text-slate-500">
                  Dedicated practice providing excellence in patient care.
                </p>
              </div>
            </div>

            <div className="order-1 md:order-2 space-y-5">
              <p className="text-xs font-semibold text-blue-600 tracking-wide">About Us</p>
              <h2 className="text-3xl md:text-4xl font-semibold text-slate-900 tracking-tight text-balance">
                Meet Dr Morgan
              </h2>
              <div className="space-y-4 text-slate-600 leading-relaxed text-base">
                <p>
                  Dr Morgan has been in practice for over 10 years. They make sure every patient
                  feels welcome and consistently strive for excellence in patient care.
                </p>
                <p>
                  With a focus on preventative dentistry, Dr Morgan is known for a caring,
                  comfortable approach that puts patients at ease.
                </p>
                <p className="font-medium text-slate-800">
                  At Nordic Dental Care, we focus on your comfort while providing expert dental
                  services.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => jumpToBookingWithService()}
                  className="text-blue-600 font-semibold hover:text-blue-700 inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  Book an appointment
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* MISSION STATEMENT */}
      <section className="py-16 sm:py-20 bg-blue-600 text-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-6">
          <HeartHandshake className="w-10 h-10 mx-auto opacity-85" />
          <h2 className="text-3xl md:text-4xl font-semibold tracking-tight">Our Mission</h2>
          <p className="text-xl md:text-2xl font-medium leading-relaxed opacity-95 text-balance">
            &ldquo;Our mission is to give every patient a comfortable, stress-free dental
            experience.&rdquo;
          </p>
          <div className="w-16 h-0.5 bg-white/30 mx-auto" />
          <p className="text-blue-100 leading-relaxed max-w-2xl mx-auto text-base">
            Nordic Dental Care is a modern practice offering a complete range of dental services,
            from general check-ups to cosmetic dentistry and more complex treatments.
          </p>
        </div>
      </section>

      {/* SERVICES IN BRIEF */}
      <section id="services" className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3">
            <p className="text-xs font-semibold text-blue-600 tracking-wide">What We Do</p>
            <h2 className="text-3xl md:text-4xl font-semibold text-slate-900 tracking-tight">
              Services in Brief
            </h2>
            <p className="text-slate-600">
              Comprehensive dental care for the whole family under one roof.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6 lg:gap-8">
            <div className="bg-slate-50 rounded-xl p-8 border border-slate-200 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 bg-blue-100 text-blue-600 rounded-lg flex items-center justify-center mb-5">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-semibold text-slate-900 mb-3">General Dentistry</h3>
                <p className="text-sm text-slate-600 mb-5 leading-relaxed">
                  Diagnosis, prevention and treatment of oral health conditions, including routine
                  check-ups and cleanings.
                </p>
                <ul className="space-y-2.5 mb-6">
                  {['Check-up & Clean', 'Dental Fillings', 'Gum Care', 'Toothache Appointments'].map(
                    (item) => (
                      <li key={item} className="flex items-center gap-2.5 text-sm text-slate-700">
                        <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{item}</span>
                      </li>
                    )
                  )}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => jumpToBookingWithService('comprehensive_exam')}
                className="text-left text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                Schedule General Visit <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-slate-50 rounded-xl p-8 border border-slate-200 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 bg-rose-100 text-rose-600 rounded-lg flex items-center justify-center mb-5">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-semibold text-slate-900 mb-3">Cosmetic Dentistry</h3>
                <p className="text-sm text-slate-600 mb-5 leading-relaxed">
                  Enhance your smile with modern aesthetic treatments tailored to natural harmony.
                </p>
                <ul className="space-y-2.5 mb-6">
                  {[
                    'Teeth Whitening',
                    'Clear Aligners',
                    'Porcelain Veneers',
                    'Implants & Bridges',
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2.5 text-sm text-slate-700">
                      <CheckCircle2 className="w-4 h-4 text-rose-500 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => jumpToBookingWithService('cosmetic_consult')}
                className="text-left text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                Schedule Cosmetic Consult <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-slate-50 rounded-xl p-8 border border-slate-200 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 bg-emerald-100 text-emerald-600 rounded-lg flex items-center justify-center mb-5">
                  <Smile className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-semibold text-slate-900 mb-3">
                  Children&apos;s Dental
                </h3>
                <p className="text-sm text-slate-600 mb-5 leading-relaxed">
                  Gentle care for little ones. Bring your children along when you come in for your
                  regular check-up.
                </p>
                <ul className="space-y-2.5 mb-6">
                  {[
                    'Check-ups & X-rays',
                    'Fissure Sealing',
                    'Preventative Care',
                    'Orthodontics for Children',
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2.5 text-sm text-slate-700">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => jumpToBookingWithService('aligner_scan')}
                className="text-left text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                Schedule Preventive Care <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <p className="mt-10 text-center text-xs text-slate-500">
            Additional Care: Restorative Dentistry · Emergency Dental Care · Senior Dental Care ·
            Dentures
          </p>
        </div>
      </section>

      {/* REAL-TIME BOOKING STUDIO */}
      <section
        id="booking-studio"
        className="bg-white py-16 lg:py-20 border-b border-slate-200"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold text-blue-600 mb-2">Real-Time Scheduling</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 text-balance">
              Book your appointment with live practitioner availability
            </h2>
          </div>

          {actionBanner && (
            <div className="mb-8 bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Check className="w-5 h-5 text-emerald-700 shrink-0" />
                <p className="text-sm font-medium text-emerald-950">{actionBanner}</p>
              </div>
              {latestBooking && (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => downloadIcsFile(latestBooking, selectedDentist)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .ics
                  </button>
                  <a
                    href={buildGoogleCalendarTemplateUrl(latestBooking, selectedDentist)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Add to Google Calendar
                  </a>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* LEFT 7 COLS */}
            <div className="lg:col-span-7 space-y-10">
              {/* Step 1: Treatment */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  01. Select Treatment
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {DENTAL_SERVICES.map((service) => {
                    const active = service.id === selectedServiceId;
                    return (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => setSelectedServiceId(service.id)}
                        className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2 mb-1.5">
                          <span className="text-xs text-slate-500">
                            {service.category} ·{' '}
                            <span className="tabular-nums">{service.durationMins} min</span>
                          </span>
                          <span className="text-xs font-mono font-medium text-slate-800 tabular-nums">
                            {service.feeLabel}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 mb-1">{service.name}</p>
                        <p className="text-xs text-slate-600 leading-relaxed">{service.summary}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Dentist */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  02. Choose Practitioner
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {activeDentists.map((dentist) => {
                    const active = dentist.id === selectedDentist?.id;
                    const openCount = openSlotsCountByDentist[dentist.id] ?? 0;
                    const imgFailed = failedDentistImages[dentist.id];

                    return (
                      <button
                        key={dentist.id}
                        type="button"
                        onClick={() => setSelectedDentistId(dentist.id)}
                        className={`text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-col ${
                          active
                            ? 'border-blue-600 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="w-14 h-14 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 mb-3 shrink-0">
                          {!imgFailed ? (
                            <img
                              src={dentist.photoUrl}
                              alt={dentist.name}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedDentistImages((prev) => ({ ...prev, [dentist.id]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-blue-700">
                              {dentist.name.replace('Dr. ', '').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900">{dentist.name}</p>
                        <p className="text-xs text-slate-500 mt-0.5 mb-2.5">{dentist.specialty}</p>
                        <div className="mt-auto pt-2.5 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between gap-2">
                          <span>{dentist.suite}</span>
                          <span
                            className={`font-mono tabular-nums ${
                              openCount > 0 ? 'text-blue-700 font-medium' : 'text-slate-400'
                            }`}
                          >
                            {openCount} open
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Date & Live Slots */}
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                  <h3 className="text-sm font-semibold text-slate-900">
                    03. Date &amp; Live Chair Availability
                  </h3>
                  {selectedDentist && (
                    <span className="text-xs text-slate-500 tabular-nums">
                      {dentistTimeSlots.filter((s) => s.state === 'available').length} of{' '}
                      {dentistTimeSlots.length} open on {formatHumanDate(selectedDate)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-3 mb-5">
                  {upcomingDates.map((dateStr) => {
                    const { weekday, day, month } = formatShortDay(dateStr);
                    const dow = getDayOfWeek(dateStr);
                    const worksDay = selectedDentist
                      ? selectedDentist.workingDays.includes(dow)
                      : true;
                    const active = dateStr === selectedDate;
                    return (
                      <button
                        key={dateStr}
                        type="button"
                        disabled={!worksDay}
                        onClick={() => {
                          setSelectedDate(dateStr);
                          setSelectedTime('');
                        }}
                        className={`min-w-[68px] px-3 py-2.5 rounded-lg border text-center transition-colors shrink-0 ${
                          !worksDay
                            ? 'border-slate-100 bg-slate-50 text-slate-400 cursor-not-allowed'
                            : active
                            ? 'border-blue-600 bg-blue-600 text-white cursor-pointer'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 cursor-pointer'
                        }`}
                      >
                        <div className="text-[11px] opacity-80">{weekday}</div>
                        <div className="text-base font-semibold font-mono tabular-nums leading-tight my-0.5">
                          {day}
                        </div>
                        <div className="text-[11px] opacity-80">{worksDay ? month : 'Off'}</div>
                      </button>
                    );
                  })}
                </div>

                {dentistTimeSlots.length === 0 ? (
                  <div className="border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-500">
                    {selectedDentist?.name || 'This practitioner'} is not scheduled on{' '}
                    {formatHumanDate(selectedDate)}. Please choose another working day.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {dentistTimeSlots.map(({ time, state }) => {
                      const isSelected = selectedTime === time;
                      const isAvailable = state === 'available';
                      const stateText =
                        state === 'available'
                          ? 'Available'
                          : state === 'booked'
                          ? 'Reserved'
                          : state === 'blocked'
                          ? 'Blocked'
                          : 'Passed';

                      return (
                        <button
                          key={time}
                          type="button"
                          disabled={!isAvailable}
                          onClick={() => setSelectedTime(time)}
                          className={`px-3 py-2.5 rounded-lg border text-left transition-colors ${
                            !isAvailable
                              ? 'border-slate-100 bg-slate-100/70 text-slate-400 cursor-not-allowed'
                              : isSelected
                              ? 'border-blue-600 bg-blue-600 text-white cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-900 hover:border-blue-500 cursor-pointer'
                          }`}
                        >
                          <div className="font-mono text-sm font-medium tabular-nums">{time}</div>
                          <div
                            className={`text-[11px] ${
                              isSelected
                                ? 'text-blue-50'
                                : isAvailable
                                ? 'text-blue-600'
                                : 'text-slate-400'
                            }`}
                          >
                            {stateText}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT 5 COLS: Patient Intake */}
            <div className="lg:col-span-5 lg:sticky lg:top-24">
              <form
                onSubmit={handleRequestBooking}
                className="bg-slate-50 border border-slate-200 rounded-xl p-6 sm:p-7"
              >
                <h3 className="text-base font-semibold text-slate-900 mb-4">
                  04. Patient Details &amp; Sync
                </h3>

                <div className="pb-5 mb-5 border-b border-slate-200 space-y-2 text-xs">
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500">Treatment</span>
                    <span className="font-medium text-slate-900 text-right">
                      {selectedService.name}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500">Practitioner</span>
                    <span className="font-medium text-slate-900 text-right">
                      {selectedDentist?.name || '—'} · {selectedDentist?.suite || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500">Selected Slot</span>
                    <span className="font-mono font-medium text-slate-900 tabular-nums text-right">
                      {selectedTime
                        ? `${formatHumanDate(selectedDate)} · ${selectedTime}`
                        : 'Choose a time slot'}
                    </span>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="patient-name"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Patient Full Name
                    </label>
                    <input
                      id="patient-name"
                      type="text"
                      required
                      maxLength={BLUEPRINT_CONSTRAINTS.maxLength.patientName}
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      placeholder="e.g. Astrid Lindholm"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="patient-email"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Email Address
                      </label>
                      <input
                        id="patient-email"
                        type="email"
                        required
                        maxLength={BLUEPRINT_CONSTRAINTS.maxLength.patientEmail}
                        value={patientEmail}
                        onChange={(e) => setPatientEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="patient-phone"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Phone Number
                      </label>
                      <input
                        id="patient-phone"
                        type="tel"
                        required
                        maxLength={BLUEPRINT_CONSTRAINTS.maxLength.patientPhone}
                        value={patientPhone}
                        onChange={(e) => setPatientPhone(e.target.value)}
                        placeholder="(555) 010-0192"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="patient-notes"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Clinical Notes (optional)
                    </label>
                    <textarea
                      id="patient-notes"
                      rows={2}
                      maxLength={BLUEPRINT_CONSTRAINTS.maxLength.notes}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Sensitivity, insurance provider, or accessibility requests"
                      className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600 resize-none"
                    />
                  </div>

                  <div className="pt-2 space-y-2.5">
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncGoogleCalendar}
                        onChange={(e) => setSyncGoogleCalendar(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <span>
                        Create Google Calendar invite for both patient and practitioner (plus .ics
                        file)
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sendEmailNotice}
                        onChange={(e) => setSendEmailNotice(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <span>Send confirmation email to patient and clinic desk via Gmail</span>
                    </label>
                    {user && !hasWorkspaceToken && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => void onConnectWorkspace()}
                          disabled={isSigningIn}
                          className="text-xs font-medium text-blue-700 underline underline-offset-4 hover:text-blue-800 cursor-pointer"
                        >
                          Connect Google Calendar &amp; Gmail for automated delivery
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {formError && (
                  <p className="mt-4 text-xs text-rose-700 leading-relaxed">{formError}</p>
                )}

                <div className="mt-6 space-y-3">
                  {!user ? (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Sign in with Google to verify your booking and enable Calendar &amp; Gmail
                        notifications.
                      </p>
                      <GoogleSignInButton
                        onClick={() => void onSignIn()}
                        disabled={isSigningIn}
                        label="Sign in with Google to Book"
                      />
                    </div>
                  ) : (
                    <button
                      type="submit"
                      disabled={!selectedTime}
                      className="w-full px-5 py-3 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer disabled:bg-slate-300 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      {selectedTime
                        ? `Review & Book ${selectedTime}`
                        : 'Select an Available Time Slot'}
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* MY VISITS SECTION */}
      <section id="my-visits" className="bg-slate-50 py-16 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs font-semibold text-blue-600 mb-2">Patient Portal</p>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                My Appointments &amp; Calendar Sync
              </h2>
            </div>
            {user && (
              <p className="text-xs text-slate-500">
                Signed in as <span className="font-medium text-slate-800">{user.email}</span>
              </p>
            )}
          </div>

          {!user ? (
            <div className="border border-slate-200 rounded-xl p-8 bg-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
              <div>
                <p className="text-base font-semibold text-slate-900 mb-1">
                  Sign in to view your upcoming dental visits
                </p>
                <p className="text-sm text-slate-600">
                  Manage reservations, download calendar files, or sync directly with Google
                  Calendar and Gmail.
                </p>
              </div>
              <GoogleSignInButton onClick={() => void onSignIn()} disabled={isSigningIn} />
            </div>
          ) : bookingsLoading ? (
            <div className="space-y-3">
              {[1, 2].map((row) => (
                <div
                  key={row}
                  className="h-20 rounded-xl border border-slate-200 bg-white animate-pulse"
                />
              ))}
            </div>
          ) : myBookings.length === 0 ? (
            <div className="border border-slate-200 rounded-xl p-8 bg-white text-center">
              <p className="text-base font-semibold text-slate-900 mb-1">
                No appointments scheduled yet
              </p>
              <p className="text-sm text-slate-600 mb-5">
                Select a practitioner and an open time slot above to book your first visit.
              </p>
              <button
                type="button"
                onClick={() => jumpToBookingWithService()}
                className="inline-block px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
              >
                Book an Appointment
              </button>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200 bg-white">
              {myBookings.map((booking) => {
                const dentist = dentists.find((d) => d.id === booking.dentistId);
                const isActive = booking.status === 'pending' || booking.status === 'confirmed';

                return (
                  <div
                    key={booking.id}
                    className="p-5 sm:p-6 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className={`font-semibold ${STATUS_STYLE[booking.status]}`}>
                          {STATUS_LABEL[booking.status]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {formatHumanDate(booking.date)} at {booking.time}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{booking.durationMins} min</span>
                      </div>

                      <p className="text-base font-semibold text-slate-900">
                        {booking.serviceName} with {booking.dentistName}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <span>
                          Calendar:{' '}
                          <strong className="font-medium text-slate-800">
                            {booking.calendarSynced ? 'Google Calendar synced' : 'Not synced'}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Email:{' '}
                          <strong className="font-medium text-slate-800">
                            {booking.emailNotified ? 'Notice sent' : 'Not sent'}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => downloadIcsFile(booking, dentist)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        .ics Invite
                      </button>

                      {isActive && hasWorkspaceToken && !booking.calendarSynced && (
                        <button
                          type="button"
                          onClick={() => openCalendarSyncDialog(booking)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          Sync Google Calendar
                        </button>
                      )}

                      {isActive && hasWorkspaceToken && !booking.emailNotified && (
                        <button
                          type="button"
                          onClick={() => openEmailSendDialog(booking)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Email Receipt
                        </button>
                      )}

                      {isActive && (
                        <button
                          type="button"
                          onClick={() => openCancelDialog(booking)}
                          className="px-3 py-2 text-xs font-medium text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Cancel Visit
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* WHY REGULAR VISITS MATTER + FAQ */}
      <section className="py-20 bg-slate-900 text-slate-300">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid md:grid-cols-2 gap-12 lg:gap-16 items-center">
          <div className="space-y-6">
            <h2 className="text-3xl md:text-4xl font-semibold text-white tracking-tight text-balance">
              Why Regular Dental Visits Matter
            </h2>
            <div className="space-y-5 text-base leading-relaxed">
              <p>
                To keep your teeth and gums healthy, it is important to schedule regular check-ups
                and dental cleanings.
              </p>
              <p className="text-white italic border border-slate-700 bg-slate-800/60 rounded-xl p-5">
                Most adults should visit the dentist about once every six months. Regular cleanings
                remove plaque and stains, reducing the risk of tooth decay and gum disease.
              </p>
              <p>
                If you experience sudden pain in your teeth or gums, book an appointment right away
                for proper evaluation and treatment.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => jumpToBookingWithService()}
                className="inline-flex items-center gap-2 bg-blue-600 text-white px-6 py-3 rounded-lg text-sm font-medium hover:bg-blue-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <CalendarPlus className="w-4 h-4" />
                Book Online
              </button>
              <a
                href="tel:+15550100100"
                className="inline-flex items-center gap-2 border border-slate-700 text-white px-6 py-3 rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Phone className="w-4 h-4" />
                Call {CLINIC_INFO.phone}
              </a>
            </div>
          </div>

          <div className="bg-slate-800 p-7 sm:p-8 rounded-2xl border border-slate-700">
            <h3 className="text-white font-semibold text-xl mb-6 flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-blue-400" />
              Frequently Asked Questions
            </h3>
            <div className="space-y-3">
              {FAQ_ITEMS.map((faq) => (
                <details
                  key={faq.q}
                  className="group bg-slate-800/60 rounded-xl overflow-hidden border border-slate-700 open:bg-slate-700/70 transition-colors"
                >
                  <summary className="flex justify-between items-center p-4 cursor-pointer text-sm font-medium text-white hover:text-blue-300 transition-colors">
                    <span>{faq.q}</span>
                    <ChevronDown className="w-4 h-4 shrink-0 group-open:rotate-180 transition-transform" />
                  </summary>
                  <div className="p-4 pt-0 text-sm text-slate-300 leading-relaxed">{faq.a}</div>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* VISIT OUR CLINIC (CONTACT & HOURS) */}
      <section id="contact" className="py-20 bg-blue-50/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-14">
            <p className="text-xs font-semibold text-blue-600 tracking-wide">Get in Touch</p>
            <h2 className="text-3xl md:text-4xl font-semibold text-slate-900 tracking-tight mt-2">
              Visit Our Clinic
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            <div className="bg-white p-8 rounded-xl border border-slate-200 space-y-6 md:col-span-1">
              <div>
                <div className="flex items-center gap-2.5 mb-2 text-blue-600">
                  <MapPin className="w-5 h-5" />
                  <h3 className="font-semibold text-slate-900">Address</h3>
                </div>
                <address className="not-italic text-slate-600 text-sm leading-relaxed pl-7">
                  123 Main Street, Suite 4
                  <br />
                  Springfield, ST 00000
                </address>
              </div>

              <div>
                <div className="flex items-center gap-2.5 mb-2 text-blue-600">
                  <Phone className="w-5 h-5" />
                  <h3 className="font-semibold text-slate-900">Phone</h3>
                </div>
                <div className="flex flex-col gap-1 pl-7">
                  <a
                    href="tel:+15550100100"
                    className="text-slate-600 hover:text-blue-600 text-sm tabular-nums"
                  >
                    {CLINIC_INFO.phone}
                  </a>
                  <a
                    href="tel:+15550100101"
                    className="text-slate-600 hover:text-blue-600 text-sm tabular-nums"
                  >
                    {CLINIC_INFO.afterHoursPhone} (after hours)
                  </a>
                </div>
              </div>

              <div className="pt-2 space-y-2.5">
                <button
                  type="button"
                  onClick={() => jumpToBookingWithService()}
                  className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white py-3 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  Book Online
                </button>
                <a
                  href="tel:+15550100100"
                  className="w-full flex items-center justify-center gap-2 bg-white text-slate-700 border border-slate-300 py-3 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors"
                >
                  Call to Book
                </a>
              </div>
            </div>

            <div className="bg-white p-8 rounded-xl border border-slate-200 md:col-span-2">
              <div className="flex items-center gap-2.5 mb-6 text-blue-600">
                <Clock className="w-5 h-5" />
                <h3 className="font-semibold text-slate-900">Operating Hours</h3>
              </div>
              <div className="grid sm:grid-cols-2 gap-x-12 gap-y-2">
                {OPERATING_HOURS.map((row) => (
                  <div
                    key={row.day}
                    className="flex justify-between items-center py-2.5 border-b border-slate-100"
                  >
                    <span className="text-sm font-medium text-slate-700">{row.day}</span>
                    <span
                      className={`text-sm font-mono tabular-nums ${
                        row.closed ? 'text-rose-600 font-medium' : 'text-slate-500'
                      }`}
                    >
                      {row.hours}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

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
