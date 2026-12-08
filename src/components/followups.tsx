import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Badge, Button, Card, CardHead, DateInput, EmptyBox, Icon, IdChip, Input, T, type TextInputRef } from './ui';
import { C } from '../theme/tokens';
import { useStore } from '../store/AppStore';
import { useActions } from '../hooks/useActions';
import { useAvailability } from '../hooks/useAvailability';
import { patientById, visitTodayFor } from '../services/selectors';
import { fillTemplate, followUpsOn, openMessage, reminderKey, templateFor } from '../services/schedule';
import { LAB_TESTS } from '../data/constants';
import { daysAhead, fmtDate, iso, pad2, todayISO } from '../utils/format';
import type { MovedFollowUp, Patient, ReminderKind } from '../types';

/* ------------------------------------------------------------------ message buttons */

/** "14:05" for a reminder sent today, otherwise "12 Dec". */
function sentLabel(at: string): string {
    const d = new Date(at);
    return iso(d) === todayISO() ? pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : fmtDate(iso(d));
}

/** WhatsApp + SMS buttons that open the patient's chat with a filled-in message and record that it was sent. */
export function MessageButtons({
    patient,
    kind,
    date,
    oldDate,
    rxId,
    testID,
}: {
    patient: Patient;
    kind: ReminderKind;
    date: string;
    oldDate?: string;
    rxId: string;
    testID?: string;
}) {
    const { db, biz, toast, markReminder, remindersSent } = useStore();
    const key = reminderKey(rxId, kind, date);
    const sentAt = remindersSent[key];
    const send = async (channel: 'whatsapp' | 'sms') => {
        const text = fillTemplate(templateFor(kind, biz), { patient, clinic: db.clinic, doctor: db.clinic.doctorName, date, oldDate });
        const ok = await openMessage(channel, patient.mobile, text);
        if (ok) {
            markReminder(key);
            toast('info', (channel === 'whatsapp' ? 'WhatsApp' : 'Messages') + ' opened', 'The reminder for ' + patient.name + ' is filled in — press send to deliver it.');
        } else toast('error', 'Unable to open', 'No app on this device can send this message.');
    };
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <Button v="s" s="xs" icon="message" label="WhatsApp" onPress={() => send('whatsapp')} testID={testID ? testID + '-wa' : undefined} />
            <Button v="s" s="xs" icon="phone" label="SMS" onPress={() => send('sms')} testID={testID ? testID + '-sms' : undefined} />
            {sentAt ? (
                <Badge
                    tone="g"
                    icon="check"
                    label={'Sent ' + sentLabel(sentAt)}
                />
            ) : null}
        </View>
    );
}

/* ------------------------------------------------------------------ follow-ups card */

type Day = 'today' | 'tomorrow';

/** Patients due back today and tomorrow, with reminder messages. Shown on both dashboards. */
export function FollowUpsCard() {
    const { db, user } = useStore();
    const a = useActions();
    const { isOff, reason } = useAvailability();
    const [day, setDay] = useState<Day>('today');
    const today = todayISO();
    const tomorrow = daysAhead(1);
    const lists: Record<Day, ReturnType<typeof followUpsOn>> = { today: followUpsOn(db, today), tomorrow: followUpsOn(db, tomorrow) };
    const date = day === 'today' ? today : tomorrow;
    const kind: ReminderKind = day === 'today' ? 'today' : 'before';
    const rows = lists[day];

    return (
        <Card testID="followups-card">
            <CardHead icon="message" title="Follow-ups" sub="Patients due back — send them a reminder" />
            <View style={{ padding: 16, gap: 12 }}>
                <View style={st.seg}>
                    {(['today', 'tomorrow'] as Day[]).map((k) => {
                        const on = k === day;
                        return (
                            <Pressable
                                key={k}
                                testID={'fu-tab-' + k}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: on }}
                                onPress={() => setDay(k)}
                                style={[st.segBtn, on && { backgroundColor: C.white, boxShadow: '0px 1px 2px #1026211a' }]}
                            >
                                <T style={{ fontSize: 13, fontWeight: '700', color: on ? C.pri700 : C.ink2 }}>{k === 'today' ? 'Due today' : 'Due tomorrow'}</T>
                                <View style={[st.cnt, on && { backgroundColor: C.pri600 }]}>
                                    <T style={{ fontSize: 11, fontWeight: '800', color: on ? C.white : C.ink2 }}>{lists[k].length}</T>
                                </View>
                            </Pressable>
                        );
                    })}
                </View>
                <T style={{ fontSize: 12, color: C.ink3 }}>{fmtDate(date) + (day === 'today' ? ' · on-the-day message' : ' · day-before reminder')}</T>
                {rows.length ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                        {rows.map((rx) => {
                            const p = patientById(db, rx.patientId);
                            if (!p) return null;
                            const inToday = day === 'today' ? visitTodayFor(db, p.id) : undefined;
                            const off = isOff(date);
                            return (
                                <View key={rx.id} style={[st.row, { flexGrow: 1, flexBasis: 300 }]} testID={'fu-row-' + rx.id}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                        <Avatar name={p.name} size="sm" />
                                        <View style={{ flex: 1, minWidth: 0 }}>
                                            <T style={{ fontWeight: '800' }}>{p.name}</T>
                                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 3 }}>
                                                <IdChip value={p.id} />
                                                <T style={{ fontSize: 12, color: C.ink3 }}>{'From ' + rx.id + ' · ' + fmtDate(rx.date)}</T>
                                            </View>
                                        </View>
                                    </View>
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                                        {inToday ? <Badge tone="g" icon="check-circle" label={'Checked in · ' + inToday.token} /> : null}
                                        {rx.followUpMovedFrom ? <Badge tone="a" icon="calendar" label={'Moved from ' + fmtDate(rx.followUpMovedFrom)} /> : null}
                                        {off ? <Badge tone="r" icon="calendar-x" label={'Doctor off · ' + (reason(date) || '')} /> : null}
                                    </View>
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
                                        <MessageButtons patient={p} kind={kind} date={date} rxId={rx.id} testID={'fu-' + rx.id} />
                                        {day === 'today' && !inToday ? (
                                            <Button s="xs" icon="plus" label="Create Visit" onPress={() => a.openVisit(p.id)} testID={'fu-visit-' + rx.id} />
                                        ) : null}
                                    </View>
                                </View>
                            );
                        })}
                    </View>
                ) : (
                    <EmptyBox
                        icon="check-circle"
                        title={day === 'today' ? 'No follow-ups due today' : 'No follow-ups due tomorrow'}
                        msg={user?.role === 'doctor' ? 'Follow-up dates come from the prescriptions you save.' : 'Follow-up dates come from the doctor’s prescriptions.'}
                        compact
                    />
                )}
            </View>
        </Card>
    );
}

/* ------------------------------------------------------------------ moved follow-ups list */

/** Follow-ups that were moved to another day, with buttons to tell each patient. */
export function MovedList({ moved }: { moved: MovedFollowUp[] }) {
    const { db } = useStore();
    if (!moved.length) return <EmptyBox icon="check-circle" title="No follow-ups to move" msg="Nobody was booked on that day." compact />;
    return (
        <View style={{ gap: 10 }}>
            {moved.map((m) => {
                const p = patientById(db, m.patientId);
                if (!p) return null;
                return (
                    <View key={m.rxId} style={st.row} testID={'moved-' + m.rxId}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <Avatar name={p.name} size="sm" />
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <T style={{ fontWeight: '800' }}>{p.name}</T>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
                                    <T style={{ fontSize: 12, color: C.ink3, textDecorationLine: 'line-through' }}>{fmtDate(m.from)}</T>
                                    <Icon name="arrow-right" size={12} color={C.ink3} />
                                    <T style={{ fontSize: 12, fontWeight: '800', color: C.pri700 }}>{fmtDate(m.to)}</T>
                                </View>
                            </View>
                        </View>
                        <View style={{ marginTop: 10 }}>
                            <MessageButtons patient={p} kind="moved" date={m.to} oldDate={m.from} rxId={m.rxId} testID={'moved-' + m.rxId} />
                        </View>
                    </View>
                );
            })}
        </View>
    );
}

/* ------------------------------------------------------------------ lab tests field */

/** Lab investigations picker: common tests as chips, free text with Enter, removable tags. */
export function LabTestsField({ value, onChange, testID = 'labs' }: { value: string[]; onChange: (v: string[]) => void; testID?: string }) {
    const [q, setQ] = useState('');
    const [focus, setFocus] = useState(false);
    const ref = useRef<TextInputRef>(null);
    const has = (t: string) => value.some((x) => x.toLowerCase() === t.toLowerCase());
    const add = (t: string) => {
        const v = t.trim();
        if (!v || has(v)) {
            setQ('');
            return;
        }
        onChange([...value, v]);
        setQ('');
        ref.current?.focus();
    };
    const chips = LAB_TESTS.filter((t) => !has(t) && (!q || t.toLowerCase().includes(q.toLowerCase()))).slice(0, 8);
    return (
        <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <Icon name="flask" size={15} color={C.pri600} />
                <T style={{ fontSize: 13, fontWeight: '700' }}>Lab Investigations</T>
                <T style={{ fontSize: 12, color: C.ink3 }}>Optional</T>
            </View>
            {value.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }} testID={testID + '-selected'}>
                    {value.map((t, i) => (
                        <View key={t + i} style={st.tag}>
                            <T style={{ fontSize: 12, fontWeight: '700', color: C.pri800 }}>{t}</T>
                            <Pressable accessibilityLabel={'Remove ' + t} hitSlop={6} onPress={() => onChange(value.filter((_, j) => j !== i))} testID={testID + '-rm-' + i}>
                                <Icon name="x" size={12} color={C.pri700} />
                            </Pressable>
                        </View>
                    ))}
                </View>
            ) : null}
            <Input
                ref={ref}
                testID={testID + '-input'}
                value={q}
                onChangeText={setQ}
                onFocus={() => setFocus(true)}
                placeholder="Search tests or type your own, then Enter…"
                autoCorrect={false}
                submitBehavior="submit"
                onSubmitEditing={() => add(chips.find((t) => q && t.toLowerCase().includes(q.toLowerCase())) || q)}
            />
            {focus || q ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>
                    {chips.map((t) => (
                        <Pressable key={t} testID={testID + '-chip-' + t} onPress={() => add(t)} style={({ pressed }) => [st.chip, pressed && { backgroundColor: C.pri50, borderColor: C.pri300 }]}>
                            <T style={{ fontSize: 12, color: C.ink2 }}>{'+ ' + t}</T>
                        </Pressable>
                    ))}
                </View>
            ) : null}
        </View>
    );
}

const st = StyleSheet.create({
    seg: { flexDirection: 'row', maxWidth: 420, backgroundColor: '#eef2f0', borderRadius: 12, padding: 4, gap: 4 },
    segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 9 },
    cnt: { minWidth: 20, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: '#dfe6e3', alignItems: 'center' },
    row: { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, backgroundColor: C.white },
    tag: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.pri200, backgroundColor: C.pri50, borderRadius: 999, paddingVertical: 5, paddingLeft: 10, paddingRight: 8 },
    chip: { borderWidth: 1, borderColor: C.line, backgroundColor: C.white, borderRadius: 9, paddingVertical: 6, paddingHorizontal: 10 },
});

/* ------------------------------------------------------------------ follow-up date picker */

const QUICK: [string, number][] = [['3 days', 3], ['1 week', 7], ['2 weeks', 14], ['1 month', 30]];

/**
 * Follow-up date field: past dates and the doctor's days off can't be picked. Quick picks jump
 * ahead and land on the next day the doctor is available.
 */
export function FollowUpPicker({ value, onChange, testID }: { value: string; onChange: (v: string) => void; testID: string }) {
    const { followUpPickerProps, isOff, reason, next } = useAvailability();
    const pick = (days: number) => {
        const target = daysAhead(days);
        onChange(isOff(target) ? next(target) || target : target);
    };
    const off = !!value && isOff(value);
    return (
        <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 6 }}>
                <T style={{ fontSize: 13, fontWeight: '700' }}>Follow-up Date</T>
                <T style={{ fontSize: 12, color: C.ink3 }}> Optional</T>
            </View>
            <DateInput testID={testID} value={value} onChange={onChange} {...followUpPickerProps} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {QUICK.map(([label, d]) => (
                    <Pressable key={label} testID={testID + '-in-' + d} onPress={() => pick(d)} style={({ pressed }) => [st.chip, pressed && { backgroundColor: C.pri50, borderColor: C.pri300 }]}>
                        <T style={{ fontSize: 12, color: C.ink2 }}>{'In ' + label}</T>
                    </Pressable>
                ))}
            </View>
            {off ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
                    <Icon name="alert-circle" size={13} color={C.rose} />
                    <T style={{ fontSize: 12, color: C.rose, fontWeight: '600', flexShrink: 1 }}>
                        {'Doctor not available on ' + fmtDate(value) + ' (' + (reason(value) || '') + '). '}
                        <T style={{ fontSize: 12, color: C.pri700, fontWeight: '800' }} onPress={() => onChange(next(value) || value)}>
                            {'Move to ' + fmtDate(next(value) || value)}
                        </T>
                    </T>
                </View>
            ) : (
                <T style={{ fontSize: 12, color: C.ink3, marginTop: 6 }}>Days the doctor is off are crossed out and can’t be chosen.</T>
            )}
        </View>
    );
}