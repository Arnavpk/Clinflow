/**
 * Doctor availability, follow-up lists and patient messages.
 * Pure functions: they take data in and return results, so the FastAPI backend can reuse the same rules.
 */
import { Linking, Platform } from 'react-native';
import type { Availability, BusinessPrefs, Clinic, Db, Leave, MovedFollowUp, Patient, Prescription, ReminderKind } from '../types';
import { fmtDate, iso, parseISO, todayISO } from '../utils/format';

/* ------------------------------------------------------------------ availability */

/** The leave entry for a date, if the doctor has marked that day off. */
export const leaveOn = (a: Availability, date: string): Leave | undefined => a.leaves.find((l) => l.date === date);

/** True when the doctor is not available on this date (weekly day off or a leave date). */
export function isUnavailable(a: Availability, date: string): boolean {
    const d = parseISO(date);
    if (!d) return false;
    return a.weeklyOff.includes(d.getDay()) || !!leaveOn(a, date);
}

/** Why the doctor is off on a date, for banners and calendar hints. */
export function unavailableReason(a: Availability, date: string, weekdayNames: string[]): string | null {
    const l = leaveOn(a, date);
    if (l) return (l.kind === 'emergency' ? 'Emergency leave' : 'Leave') + (l.reason ? ' — ' + l.reason : '');
    const d = parseISO(date);
    if (d && a.weeklyOff.includes(d.getDay())) return 'Weekly day off (' + weekdayNames[d.getDay()] + ')';
    return null;
}

/** First date strictly after `from` on which the doctor is available (searches up to a year ahead). */
export function nextAvailable(a: Availability, from: string): string | null {
    const start = parseISO(from) || new Date();
    for (let i = 1; i <= 366; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const s = iso(d);
        if (!isUnavailable(a, s)) return s;
    }
    return null;
}

/** Upcoming leave entries (today onwards), soonest first. */
export const upcomingLeaves = (a: Availability) => a.leaves.filter((l) => l.date >= todayISO()).sort((x, y) => x.date.localeCompare(y.date));

/* ------------------------------------------------------------------ follow-ups */

/**
 * Prescriptions whose follow-up falls on `date`, one per patient (the latest prescription wins,
 * so an older follow-up that was replaced by a newer prescription is not counted twice).
 */
export function followUpsOn(db: Db, date: string): Prescription[] {
    const latest = new Map<string, Prescription>();
    for (const rx of db.prescriptions) {
        const cur = latest.get(rx.patientId);
        if (!cur || rx.date > cur.date || (rx.date === cur.date && rx.id > cur.id)) latest.set(rx.patientId, rx);
    }
    return [...latest.values()].filter((rx) => rx.followUp === date).sort((x, y) => x.patientId.localeCompare(y.patientId));
}

/** Future follow-ups (from `fromDate` on) that fall on unavailable days. */
export function followUpsOnUnavailable(db: Db, a: Availability, fromDate = todayISO()): Prescription[] {
    return db.prescriptions.filter((rx) => !!rx.followUp && rx.followUp >= fromDate && isUnavailable(a, rx.followUp));
}

/**
 * Moves every follow-up that falls on an unavailable day (from `fromDate` on) to the doctor's next
 * available day. Mutates `db` and returns what moved so patients can be told.
 */
export function rescheduleFollowUps(db: Db, a: Availability, fromDate = todayISO()): MovedFollowUp[] {
    const moved: MovedFollowUp[] = [];
    for (const rx of db.prescriptions) {
        if (!rx.followUp || rx.followUp < fromDate || !isUnavailable(a, rx.followUp)) continue;
        const to = nextAvailable(a, rx.followUp);
        if (!to) continue;
        moved.push({ rxId: rx.id, patientId: rx.patientId, from: rx.followUp, to });
        if (!rx.followUpMovedFrom) rx.followUpMovedFrom = rx.followUp;
        rx.followUp = to;
    }
    return moved;
}

/* ------------------------------------------------------------------ messages */

export interface MessageContext {
    patient: Patient;
    clinic: Clinic;
    doctor: string;
    date: string;
    oldDate?: string;
}

/** Fills a template's {placeholders}. Unknown placeholders are left as typed. */
export function fillTemplate(tpl: string, c: MessageContext): string {
    const vals: Record<string, string> = {
        patient: c.patient.name,
        doctor: c.doctor || c.clinic.doctorName,
        clinic: c.clinic.name,
        date: fmtDate(c.date),
        oldDate: c.oldDate ? fmtDate(c.oldDate) : '',
        timings: c.clinic.timings,
        phone: c.clinic.phone,
    };
    return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vals ? vals[k] : m));
}

export function templateFor(kind: ReminderKind, biz: BusinessPrefs): string {
    return kind === 'before' ? biz.followUpMsgBefore : kind === 'today' ? biz.followUpMsgToday : biz.rescheduleMsg;
}

/** Indian mobile → WhatsApp/SMS number with country code (10 digits get +91). */
export function intlNumber(mobile: string): string {
    const d = mobile.replace(/\D/g, '');
    return d.length === 10 ? '91' + d : d;
}

export function messageUrl(channel: 'whatsapp' | 'sms', mobile: string, text: string): string {
    const n = intlNumber(mobile);
    return channel === 'whatsapp'
        ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(text)
        : 'sms:+' + n + (Platform.OS === 'ios' ? '&' : '?') + 'body=' + encodeURIComponent(text);
}

/** Opens WhatsApp or the SMS app with the message filled in. Resolves false if no app could open it. */
export async function openMessage(channel: 'whatsapp' | 'sms', mobile: string, text: string): Promise<boolean> {
    try {
        await Linking.openURL(messageUrl(channel, mobile, text));
        return true;
    } catch {
        return false;
    }
}

/** Key used to remember which reminders were already sent (per prescription, kind and date). */
export const reminderKey = (rxId: string, kind: ReminderKind, date: string) => rxId + '|' + kind + '|' + date;