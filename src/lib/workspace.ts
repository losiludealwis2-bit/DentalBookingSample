import { CLINIC_INFO, getDentistEmail } from '../data/clinicDefaults';
import { Booking, Dentist } from '../types/clinic';

export function formatSlotId(dentistId: string, date: string, time: string): string {
  return `${dentistId}_${date}_${time.replace(':', '')}`;
}

export function generateTimeSlotsForDentist(dentist: Dentist): string[] {
  const slots: string[] = [];
  const step = dentist.slotDurationMins || 30;
  let totalMinutes = dentist.startHour * 60;
  const endMinutes = dentist.endHour * 60;

  while (totalMinutes + step <= endMinutes) {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    totalMinutes += step;
  }
  return slots;
}

export function getUpcomingDates(count = 14): string[] {
  const dates: string[] = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    dates.push(`${yyyy}-${mm}-${dd}`);
  }
  return dates;
}

export function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

export function formatHumanDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatShortDay(dateStr: string): { weekday: string; day: string; month: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return {
    weekday: dt.toLocaleDateString('en-US', { weekday: 'short' }),
    day: String(d).padStart(2, '0'),
    month: dt.toLocaleDateString('en-US', { month: 'short' }),
  };
}

export function isPastSlotToday(dateStr: string, timeStr: string): boolean {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  if (dateStr < todayStr) return true;
  if (dateStr > todayStr) return false;
  const [hh, mm] = timeStr.split(':').map(Number);
  const slotDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm);
  return slotDate.getTime() <= now.getTime() + 15 * 60 * 1000;
}

function computeEndDateTime(dateStr: string, timeStr: string, durationMins: number): {
  startIsoLocal: string;
  endIsoLocal: string;
  icsStart: string;
  icsEnd: string;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const start = new Date(y, m - 1, d, hh, mm, 0);
  const end = new Date(start.getTime() + durationMins * 60 * 1000);

  const pad = (n: number) => String(n).padStart(2, '0');
  const toLocalIso = (dt: Date) =>
    `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
      dt.getHours()
    )}:${pad(dt.getMinutes())}:00`;
  const toIcs = (dt: Date) =>
    `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(
      dt.getHours()
    )}${pad(dt.getMinutes())}00`;

  return {
    startIsoLocal: toLocalIso(start),
    endIsoLocal: toLocalIso(end),
    icsStart: toIcs(start),
    icsEnd: toIcs(end),
  };
}

export function buildIcsContent(booking: Booking, dentist?: Dentist): string {
  const { icsStart, icsEnd } = computeEndDateTime(
    booking.date,
    booking.time,
    booking.durationMins
  );
  const dentistEmail = dentist
    ? getDentistEmail(dentist)
    : `${booking.dentistId}@${CLINIC_INFO.domain}`;
  const suiteLabel = dentist?.suite ? ` (${dentist.suite})` : '';
  const summary = `${booking.serviceName} with ${booking.dentistName}`;
  const description = [
    `Clinic: ${CLINIC_INFO.name}`,
    `Service: ${booking.serviceName} (${booking.durationMins} min)`,
    `Practitioner: ${booking.dentistName}`,
    `Patient: ${booking.patientName} (${booking.patientEmail})`,
    booking.notes ? `Notes: ${booking.notes}` : '',
  ]
    .filter(Boolean)
    .join('\\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nordic Dental Care//Appointment Booking//EN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${booking.id}@${CLINIC_INFO.domain}`,
    `DTSTAMP:${icsStart}`,
    `DTSTART:${icsStart}`,
    `DTEND:${icsEnd}`,
    `SUMMARY:${summary}`,
    `LOCATION:${CLINIC_INFO.name}, ${CLINIC_INFO.address}${suiteLabel}`,
    `DESCRIPTION:${description}`,
    `ORGANIZER;CN=${CLINIC_INFO.name}:mailto:${CLINIC_INFO.defaultClinicNotificationEmail}`,
    `ATTENDEE;CN=${booking.patientName};RSVP=TRUE:mailto:${booking.patientEmail}`,
    `ATTENDEE;CN=${booking.dentistName};RSVP=TRUE:mailto:${dentistEmail}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadIcsFile(booking: Booking, dentist?: Dentist) {
  const content = buildIcsContent(booking, dentist);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nordic-dental-${booking.date}-${booking.time.replace(':', '')}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildGoogleCalendarTemplateUrl(booking: Booking, dentist?: Dentist): string {
  const { icsStart, icsEnd } = computeEndDateTime(
    booking.date,
    booking.time,
    booking.durationMins
  );
  const dentistEmail = dentist
    ? getDentistEmail(dentist)
    : `${booking.dentistId}@${CLINIC_INFO.domain}`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${booking.serviceName} — ${booking.dentistName}`,
    dates: `${icsStart}/${icsEnd}`,
    location: `${CLINIC_INFO.name}, ${CLINIC_INFO.address}`,
    details: `Patient: ${booking.patientName}\nPhone: ${booking.patientPhone}\nNotes: ${booking.notes || 'None'}`,
    add: `${booking.patientEmail},${dentistEmail}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export async function createGoogleCalendarEvent(params: {
  accessToken: string;
  booking: Booking;
  dentist?: Dentist;
  clinicEmail?: string;
}): Promise<{ id: string; htmlLink?: string }> {
  const { accessToken, booking, dentist, clinicEmail } = params;
  const { startIsoLocal, endIsoLocal } = computeEndDateTime(
    booking.date,
    booking.time,
    booking.durationMins
  );
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles';
  const suiteLabel = dentist?.suite ? ` (${dentist.suite})` : '';
  const clinicianTargetEmail = clinicEmail || CLINIC_INFO.defaultClinicNotificationEmail;

  const attendees = [{ email: booking.patientEmail, displayName: booking.patientName }];
  if (clinicianTargetEmail.toLowerCase() !== booking.patientEmail.toLowerCase()) {
    attendees.push({
      email: clinicianTargetEmail,
      displayName: `${booking.dentistName} (Clinic Schedule)`,
    });
  }

  const eventBody = {
    summary: `${booking.serviceName} — ${booking.dentistName}`,
    location: `${CLINIC_INFO.name}, ${CLINIC_INFO.address}${suiteLabel}`,
    description: [
      `Appointment Reference: ${booking.id}`,
      `Patient: ${booking.patientName} (${booking.patientEmail} · ${booking.patientPhone})`,
      `Dentist: ${booking.dentistName}`,
      `Service: ${booking.serviceName} (${booking.durationMins} minutes)`,
      booking.notes ? `Notes: ${booking.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    start: { dateTime: startIsoLocal, timeZone },
    end: { dateTime: endIsoLocal, timeZone },
    attendees,
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'email', minutes: 1440 },
        { method: 'popup', minutes: 60 },
      ],
    },
  };

  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(eventBody),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Calendar API error (${res.status}): ${errText}`);
  }

  return res.json();
}

export async function deleteGoogleCalendarEvent(params: {
  accessToken: string;
  eventId: string;
}): Promise<void> {
  const { accessToken, eventId } = params;
  if (!eventId) return;
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
      eventId
    )}?sendUpdates=all`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    const errText = await res.text();
    throw new Error(`Google Calendar delete error (${res.status}): ${errText}`);
  }
}

function encodeBase64Standard(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeBase64Url(str: string): string {
  return encodeBase64Standard(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmailMessage(params: {
  accessToken: string;
  to: string;
  cc?: string;
  subject: string;
  bodyText: string;
}): Promise<{ id: string }> {
  const { accessToken, to, cc, subject, bodyText } = params;

  const headers = [
    `To: ${to}`,
    cc && cc.toLowerCase() !== to.toLowerCase() ? `Cc: ${cc}` : null,
    `Subject: =?UTF-8?B?${encodeBase64Standard(subject)}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ]
    .filter(Boolean)
    .join('\r\n');

  const rawMessage = `${headers}\r\n\r\n${bodyText}`;
  const raw = encodeBase64Url(rawMessage);

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail API error (${res.status}): ${errText}`);
  }

  return res.json();
}

export function buildBookingEmailBody(params: {
  booking: Booking;
  dentist?: Dentist;
  kind: 'booked' | 'confirmed' | 'cancelled' | 'reminder';
}): { subject: string; body: string } {
  const { booking, dentist, kind } = params;
  const humanDate = formatHumanDate(booking.date);
  const suiteLabel = dentist?.suite ? ` (${dentist.suite})` : '';

  const headlineMap = {
    booked: `Appointment Request Received — ${humanDate} at ${booking.time}`,
    confirmed: `Appointment Confirmed — ${humanDate} at ${booking.time}`,
    cancelled: `Appointment Cancelled — ${humanDate} at ${booking.time}`,
    reminder: `Upcoming Dental Visit Reminder — ${humanDate} at ${booking.time}`,
  };

  const introMap = {
    booked: `Thank you for scheduling with ${CLINIC_INFO.name}. Your appointment slot is reserved and awaiting final clinic confirmation.`,
    confirmed: `Your dental visit at ${CLINIC_INFO.name} is confirmed. Please arrive 10 minutes before your scheduled time.`,
    cancelled: `This notice confirms that the following appointment at ${CLINIC_INFO.name} has been cancelled and the time slot has been released.`,
    reminder: `This is a friendly reminder of your upcoming dental visit at ${CLINIC_INFO.name}.`,
  };

  const body = [
    `Hello ${booking.patientName},`,
    '',
    introMap[kind],
    '',
    'Appointment Summary',
    `• Treatment: ${booking.serviceName} (${booking.durationMins} min)`,
    `• Practitioner: ${booking.dentistName}${suiteLabel}`,
    `• Date & Time: ${humanDate} at ${booking.time}`,
    `• Location: ${CLINIC_INFO.name}, ${CLINIC_INFO.address}`,
    `• Patient Contact: ${booking.patientPhone}`,
    `• Reference ID: ${booking.id}`,
    booking.notes ? `• Notes: ${booking.notes}` : '',
    '',
    `Questions or rescheduling? Call our front desk at ${CLINIC_INFO.phone}.`,
    '',
    `Warm regards,`,
    `${CLINIC_INFO.name} Care Team`,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  return {
    subject: headlineMap[kind],
    body,
  };
}
