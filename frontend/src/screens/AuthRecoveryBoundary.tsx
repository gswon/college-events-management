import { useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { Modal } from 'react-native';
import AuthScreen from './AuthScreen';
import ForgotPasswordRecoveryScreen from './ForgotPasswordRecoveryScreen';
import { subscribePasswordRecovery } from '../services/passwordRecoveryLauncher';

type Props = ComponentProps<typeof AuthScreen>;

/** Keeps the current auth UI intact and shows recovery as a separate modal. */
export default function AuthRecoveryBoundary(props: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => subscribePasswordRecovery(() => setOpen(true)), []);

  return (
    <>
      <AuthScreen {...props} />
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setOpen(false)}
      >
        <ForgotPasswordRecoveryScreen onBack={() => setOpen(false)} />
      </Modal>
    </>
  );
}
