import { Timestamp } from 'firebase/firestore';

export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';
export type SlotStatus = 'booked' | 'blocked';
export type NotificationChannel = 'gmail' | 'calendar' | 'ics';
export type NotificationStatus = 'sent' | 'queued' | 'failed';
export type RecipientRole = 'patient' | 'dentist' | 'both';

export const BLUEPRINT_CONSTRAINTS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  datePattern: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  timePattern: /^[0-9]{2}:[0-9]{2}$/,
  emailPattern: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
  maxLength: {
    id: 128,
    dentistName: 80,
    serviceName: 80,
    patientName: 100,
    patientEmail: 150,
    patientPhone: 30,
    notes: 500,
    calendarEventId: 200,
    subject: 180,
  },
} as const;

export interface Dentist {
  id: string;
  name: string;
  specialty: string;
  bio: string;
  photoUrl: string;
  suite: string;
  dentistHandle: string;
  slotDurationMins: number;
  startHour: number;
  endHour: number;
  workingDays: number[];
  active: boolean;
  updatedAt?: Timestamp;
}

export interface DentalService {
  id: string;
  name: string;
  category: string;
  durationMins: number;
  feeLabel: string;
  summary: string;
}

export interface SlotLock {
  slotId: string;
  dentistId: string;
  date: string;
  time: string;
  status: SlotStatus;
  bookingId: string;
  bookedByUid: string;
  updatedAt?: Timestamp;
}

export interface Booking {
  id: string;
  slotId: string;
  dentistId: string;
  dentistName: string;
  serviceId: string;
  serviceName: string;
  durationMins: number;
  date: string;
  time: string;
  patientUid: string;
  patientName: string;
  patientEmail: string;
  patientPhone: string;
  notes: string;
  status: BookingStatus;
  calendarEventId: string;
  calendarSynced: boolean;
  emailNotified: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NotificationLog {
  id: string;
  bookingId: string;
  patientUid: string;
  recipientRole: RecipientRole;
  recipientEmail: string;
  channel: NotificationChannel;
  subject: string;
  status: NotificationStatus;
  externalId: string;
  createdAt?: Timestamp;
}
