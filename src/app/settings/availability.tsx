import { Guard } from '../../layout/Page';
import { AvailabilityScreen } from '../../screens/SettingsScreens';

export default function Route() {
    return (
        <Guard roles={['doctor']}>
            <AvailabilityScreen />
        </Guard>
    );
}