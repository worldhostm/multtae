import { z } from 'zod';
import {
  BULK_SCHEDULE_ACTIONS,
  BUSINESS_TYPES,
  CONFIRM_MODES,
  DEPOSIT_MODES,
  OTP_PURPOSES,
  SCHEDULE_DECISIONS,
} from './enums';
import { isValidDateString } from './time';

/** E.164 (+8210...) 또는 국내 010 형식을 받아 E.164로 정규화 */
export const phoneSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[-\s]/g, ''))
  .refine((s) => /^(\+82\d{9,10}|0\d{9,10})$/.test(s), { message: '휴대폰 번호 형식이 올바르지 않아요' })
  .transform((s) => (s.startsWith('0') ? `+82${s.slice(1)}` : s));

export const dateStringSchema = z.string().refine(isValidDateString, { message: 'YYYY-MM-DD 형식이어야 해요' });
export const timeStringSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM 형식이어야 해요');
export const uuidSchema = z.uuid();
export const wonSchema = z.number().int().min(0);
export const slugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/, '영문 소문자·숫자·하이픈 3~40자');

// ---- Auth ----
export const phoneRequestSchema = z.object({
  phone: phoneSchema,
  purpose: z.enum(OTP_PURPOSES),
});
export const phoneVerifySchema = z.object({
  challengeId: uuidSchema,
  code: z.string().regex(/^\d{6}$/),
  /** LOOKUP 재인증 시 예약번호 추가 확인 (11.1) */
  bookingNo: z.string().optional(),
  name: z.string().trim().min(1).max(40).optional(),
});
export const updateMeSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  fontScale: z.number().int().min(1).max(3).optional(),
  marketingOptIn: z.boolean().optional(),
});
export const pushSubscriptionSchema = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string(), auth: z.string() }),
});

// ---- Booking (customer) ----
export const holdSchema = z.object({
  scheduleId: uuidSchema,
  partySize: z.number().int().min(1).max(50),
});
export const passengerInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  phone: phoneSchema.optional(),
  isLeader: z.boolean().optional(),
});
export const bookingDetailsSchema = z.object({
  guestName: z.string().trim().min(1).max(40),
  guestPhone: phoneSchema.optional(),
  passengers: z.array(passengerInputSchema).max(50).optional(),
  requestNote: z.string().trim().max(300).optional(),
  expectedVersion: z.number().int().optional(),
});
export const paymentPrepareSchema = z.object({});
export const paymentConfirmSchema = z.object({
  paymentKey: z.string().min(1),
  orderId: z.string().min(1),
  amount: wonSchema,
});
export const cancelBookingSchema = z.object({
  quoteId: uuidSchema.optional(),
  expectedRefundAmount: wonSchema.optional(),
  reasonNote: z.string().trim().max(200).optional(),
});

// ---- Owner: business ----
export const businessCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  slug: slugSchema,
  types: z.array(z.enum(BUSINESS_TYPES)).min(1),
  phone: phoneSchema,
  portName: z.string().trim().max(60).optional(),
  address: z.string().trim().max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  meetingPoint: z.object({ name: z.string().max(100), note: z.string().max(300).optional() }).optional(),
  bizRegNo: z.string().regex(/^\d{3}-?\d{2}-?\d{5}$/).optional(),
  bizRegImageKey: z.string().max(200).optional(),
  description: z.string().trim().max(2000).optional(),
});
export const businessUpdateSchema = businessCreateSchema.partial().extend({
  expectedVersion: z.number().int().optional(),
});
export const businessSettingsSchema = z.object({
  confirmMode: z.enum(CONFIRM_MODES).optional(),
  depositMode: z.enum(DEPOSIT_MODES).optional(),
  depositRate: z.number().int().min(0).max(100).optional(),
  approvalTimeoutMin: z.number().int().min(10).max(1440).optional(),
  notifyQuietHours: z.object({ start: timeStringSchema, end: timeStringSchema }).nullable().optional(),
  defaultPolicyId: uuidSchema.nullable().optional(),
});
export const claimBusinessSchema = z.object({
  challengeId: uuidSchema,
  code: z.string().regex(/^\d{6}$/),
});

export const cancellationRuleSchema = z.object({
  days_before: z.number().int().min(0).max(365),
  refund_pct: z.number().int().min(0).max(100),
});
export const policySchema = z.object({
  name: z.string().trim().min(1).max(60),
  rules: z
    .array(cancellationRuleSchema)
    .min(1)
    .refine((rs) => rs.some((r) => r.days_before === 0), { message: '당일(0일) 규칙이 있어야 해요' }),
  isDefault: z.boolean().optional(),
});
export const memberSchema = z.object({
  phone: phoneSchema,
  role: z.enum(['MANAGER', 'STAFF']),
});

// ---- Owner: vessel / product / schedule ----
export const vesselSchema = z.object({
  name: z.string().trim().min(1).max(60),
  capacity: z.number().int().min(1).max(200),
  registrationNo: z.string().trim().max(40).optional(),
});
export const productSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(2000).optional(),
  images: z.array(z.string().max(300)).max(10).optional(),
  vesselId: uuidSchema,
  species: z.array(z.string().trim().max(20)).max(10).default([]),
  departTime: timeStringSchema,
  returnTime: timeStringSchema,
  defaultCapacity: z.number().int().min(1).max(200),
  pricePerPerson: wonSchema,
  includes: z.array(z.string().trim().max(30)).max(10).default([]),
  policyId: uuidSchema.optional(),
  isActive: z.boolean().optional(),
});
export const productUpdateSchema = productSchema.partial().extend({ expectedVersion: z.number().int().optional() });
export const recurrenceSchema = z.object({
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  startDate: dateStringSchema,
  endDate: dateStringSchema.optional(),
  capacityOverride: z.number().int().min(1).max(200).optional(),
});
export const generateSchedulesSchema = z.object({
  productId: uuidSchema.optional(),
  daysAhead: z.number().int().min(1).max(90).default(60),
});
export const bulkScheduleSchema = z.object({
  productId: uuidSchema,
  dates: z.array(dateStringSchema).min(1).max(62),
  action: z.enum(BULK_SCHEDULE_ACTIONS),
  capacity: z.number().int().min(1).max(200).optional(),
  pricePerPerson: wonSchema.optional(),
});
export const decisionSchema = z.object({
  decision: z.enum(SCHEDULE_DECISIONS),
  expectedVersion: z.number().int(),
  note: z.string().trim().max(300).optional(),
});

// ---- Owner: bookings ----
export const quickBookingSchema = z.object({
  scheduleId: uuidSchema,
  guestName: z.string().trim().min(1).max(40),
  guestPhone: phoneSchema,
  partySize: z.number().int().min(1).max(50),
  paymentMethod: z.enum(['ONSITE', 'TRANSFER', 'LINK']),
  requestNote: z.string().trim().max(300).optional(),
});
export const rejectSchema = z.object({
  reasonCode: z.enum(['FULL', 'WEATHER_RISK', 'OTHER']),
  note: z.string().trim().max(200).optional(),
});
export const ownerCancelSchema = z.object({
  note: z.string().trim().max(200).optional(),
});
export const ownerBookingPatchSchema = z.object({
  expectedVersion: z.number().int(),
  partySize: z.number().int().min(1).max(50).optional(),
  requestNote: z.string().trim().max(300).optional(),
  amountPaidOnsite: wonSchema.optional(),
});
export const manifestCheckSchema = z.object({
  operationId: uuidSchema,
  passengerId: uuidSchema,
  expectedVersion: z.number().int(),
  boarded: z.boolean(),
});

export type PhoneRequest = z.infer<typeof phoneRequestSchema>;
export type PhoneVerify = z.infer<typeof phoneVerifySchema>;
export type HoldInput = z.infer<typeof holdSchema>;
export type BookingDetailsInput = z.infer<typeof bookingDetailsSchema>;
export type PaymentConfirmInput = z.infer<typeof paymentConfirmSchema>;
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;
export type BusinessCreate = z.infer<typeof businessCreateSchema>;
export type BusinessSettings = z.infer<typeof businessSettingsSchema>;
export type PolicyInput = z.infer<typeof policySchema>;
export type VesselInput = z.infer<typeof vesselSchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type RecurrenceInput = z.infer<typeof recurrenceSchema>;
export type BulkScheduleInput = z.infer<typeof bulkScheduleSchema>;
export type DecisionInput = z.infer<typeof decisionSchema>;
export type QuickBookingInput = z.infer<typeof quickBookingSchema>;
export type ManifestCheckInput = z.infer<typeof manifestCheckSchema>;
