import { DentalService, Dentist } from '../types/clinic';

export const CLINIC_INFO = {
  name: 'Nordic Dental Care',
  address: '123 Main Street, Suite 4, Springfield, ST 00000',
  phone: '(555) 010-0100',
  afterHoursPhone: '(555) 010-0101',
  hours: 'Mon – Fri · 8am – 5pm · Sat 9am – 1pm',
  domain: 'nordicdental.care',
  defaultClinicNotificationEmail: 'losiludealwis@gmail.com',
  heroImage: '/src/assets/images/hero_dental_studio_1795874562466.jpg',
  suiteImage: '/src/assets/images/suite_treatment_room_1795874564044.jpg',
} as const;

export const ADMIN_EMAILS = ['losiludealwis@gmail.com'] as const;

export const DENTAL_SERVICES: DentalService[] = [
  {
    id: 'comprehensive_exam',
    name: 'Comprehensive Exam & Hygiene',
    category: 'Preventive Care',
    durationMins: 45,
    feeLabel: '$165',
    summary: 'Digital 3D intraoral scan, periodontal assessment, and gentle guided biofilm cleaning.',
  },
  {
    id: 'cosmetic_consult',
    name: 'Porcelain & Cosmetic Consultation',
    category: 'Aesthetic Dentistry',
    durationMins: 45,
    feeLabel: '$140',
    summary: 'Minimal-prep veneer planning, shade matching, and digital smile trial preview.',
  },
  {
    id: 'endodontic_eval',
    name: 'Endodontic & Implant Evaluation',
    category: 'Restorative Surgery',
    durationMins: 60,
    feeLabel: '$195',
    summary: 'CBCT diagnostic imaging, root canal comfort assessment, and titanium/zirconia planning.',
  },
  {
    id: 'aligner_scan',
    name: 'Preventive & Clear Aligner Scan',
    category: 'Orthodontics',
    durationMins: 30,
    feeLabel: '$110',
    summary: 'Bite alignment check, digital optical impression, and custom clear tray timeline.',
  },
];

export const DEFAULT_DENTISTS: Dentist[] = [
  {
    id: 'dr_sarah_jensen',
    name: 'Dr. Sarah Jensen',
    specialty: 'General & Cosmetic Dentistry',
    bio: 'Twelve years in minimally invasive restorative dentistry and natural ceramic veneers with a calm, unhurried chairside approach.',
    photoUrl: '/src/assets/images/dentist_elena_vance_1795874562412.jpg',
    suite: 'Suite 01',
    dentistHandle: 'sarah.jensen',
    slotDurationMins: 30,
    startHour: 9,
    endHour: 17,
    workingDays: [1, 2, 3, 4, 5],
    active: true,
  },
  {
    id: 'dr_elias_thorne',
    name: 'Dr. Elias Thorne',
    specialty: 'Endodontics & Implant Specialist',
    bio: 'Microscopic endodontist and surgical implant specialist focused on pain-free diagnostics and single-visit precision care.',
    photoUrl: '/src/assets/images/dentist_marcus_chen_1795874563878.jpg',
    suite: 'Suite 02',
    dentistHandle: 'elias.thorne',
    slotDurationMins: 30,
    startHour: 8,
    endHour: 16,
    workingDays: [1, 2, 3, 4, 5, 6],
    active: true,
  },
  {
    id: 'dr_claire_lindqvist',
    name: 'Dr. Claire Lindqvist',
    specialty: 'Preventive & Orthodontic Care',
    bio: 'Specialist in preventive oral health, pediatric comfort visits, and digitally guided clear aligner therapy.',
    photoUrl: '/src/assets/images/dentist_priya_nair_1795874563284.jpg',
    suite: 'Suite 03',
    dentistHandle: 'claire.lindqvist',
    slotDurationMins: 30,
    startHour: 9,
    endHour: 18,
    workingDays: [1, 2, 3, 4, 5, 6],
    active: true,
  },
];

export function getDentistEmail(dentist: Pick<Dentist, 'dentistHandle'>): string {
  return `${dentist.dentistHandle}@${CLINIC_INFO.domain}`;
}
