import { useCallback, useMemo } from 'react';
import { Platform } from 'react-native';
import { useStore } from '../store/AppStore';
import { WEEKDAYS_SHORT } from '../data/constants';
import { isUnavailable, nextAvailable, unavailableReason } from '../services/schedule';
import { todayISO } from '../utils/format';

/** Doctor availability helpers for date pickers, banners and rescheduling. */
export function useAvailability() {
    const { availability } = useStore();
    const isOff = useCallback((d: string) => isUnavailable(availability, d), [availability]);
    const reason = useCallback((d: string) => unavailableReason(availability, d, WEEKDAYS_SHORT), [availability]);
    const next = useCallback((d: string) => nextAvailable(availability, d), [availability]);
    const today = todayISO();
    return useMemo(
        () => ({
            availability,
            isOff,
            reason,
            next,
            todayOff: isOff(today),
            todayReason: reason(today),
            /** Props for a follow-up DateInput: no past dates and none of the doctor's days off. */
            followUpPickerProps: { minDate: today, isDisabled: isOff, disabledLabel: 'Doctor not available' },
        }),
        [availability, isOff, reason, next, today],
    );
}

/** True in the iOS/Android app. The web build keeps tables; the phone app uses cards. */
export const IS_APP = Platform.OS !== 'web';