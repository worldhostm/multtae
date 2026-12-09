import type { BookingView } from '@multtae/api-client';
export type { BookingView };

export interface TodayView {
  date: string;
  todos: { kind: 'APPROVALS' | 'DECISION' | 'UNPAID_LINKS'; title: string; count?: number; scheduleId?: string }[];
  schedules: { id: string; date: string; departAt: string; status: string; productName: string; capacity: number; reserved: number; pendingApproval: number; processingPayments: number }[];
  pendingApprovals: BookingView[];
}
export interface CalendarItem {
  id: string; productId: string; productName: string; date: string; departAt: string; returnAt: string; bookingClosesAt: string; capacity: number; reserved: number; remaining: number; pricePerPerson: number; status: string; version: number;
}
export interface DecisionPreview {
  schedule: { id: string; date: string; departAt: string; status: string; productName: string; version: number };
  scheduleVersion: number; totalBookings: number; totalPassengers: number; confirmed: number; confirmedPassengers: number; pendingApproval: number; processingPayments: number; unpaidHolds: number; refundTotal: number;
  bookings: { id: string; bookingNo: string; status: string; guestName: string | null; partySize: number; amountPaid: number; refundExpected: number }[];
  canDepart: boolean; blockers: string[]; alternatives: { id: string; date: string; departAt: string; capacity: number }[]; note: string;
}
export interface DecisionResult {
  operationId: string; decision: string; createdAt: string; complete: boolean; allRefundsDone: boolean; allNotified: boolean;
  bookings: { bookingId: string; bookingNo: string; guestName: string | null; partySize: number; status: string; amountPaid: number; amountRefunded: number; refund: { status: string; items: { amount: number; status: string }[] }; notification: { status: string; channels: { channel: string; status: string }[] } }[];
}
export interface Manifest {
  schedule: { id: string; date: string; departAt: string; status: string; productName: string; capacity: number };
  totalPassengers: number; boarded: number;
  bookings: { id: string; bookingNo: string; status: string; guestName: string | null; guestPhone: string; partySize: number; paymentMethod: string; amountPaid: number; amountOnsite: number; amountPaidOnsite: number; requestNote: string | null; passengers: { id: string; name: string; phone: string | null; isLeader: boolean; boardedAt: string | null; version: number }[] }[];
}
export interface Vessel { id: string; name: string; capacity: number; registrationNo: string | null }
export interface Policy { id: string; name: string; rules: { days_before: number; refund_pct: number }[]; isDefault: boolean; version: number }
export interface Recurrence { id: string; weekdays: number[]; startDate: string; endDate: string | null; capacityOverride: number | null }
export interface Product {
  id: string; name: string; description: string | null; images: string[]; isActive: boolean; vesselId: string; species: string[]; departTime: string; returnTime: string; defaultCapacity: number; pricePerPerson: number; includes: string[]; policyId: string | null; version: number;
  vessel?: Vessel; policy?: Policy | null; recurrences?: Recurrence[];
}
export interface Settings { confirmMode: 'INSTANT' | 'APPROVAL'; depositMode: 'DEPOSIT_RATE' | 'FULL' | 'ONSITE_ALLOWED'; depositRate: number; approvalTimeoutMin: number; notifyQuietHours: { start: string; end: string } | null; defaultPolicyId: string | null; version: number }
export interface Member { id: string; role: 'OWNER' | 'MANAGER' | 'STAFF'; user: { id: string; name: string | null; phone: string } }
export interface Business { id: string; name: string; slug: string; status: string; phone: string; portName: string | null; address: string | null; description: string | null; bizRegNo: string | null; meetingPoint: { name?: string; note?: string } | null; version: number; lat: number | null; lng: number | null }
