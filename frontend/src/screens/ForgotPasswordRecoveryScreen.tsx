import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

declare const process: { env: { EXPO_PUBLIC_API_BASE_URL?: string } };

type Stage = 'email' | 'code' | 'complete';
type ApiError = { detail?: string | { msg?: string }[]; error?: { message?: string }; message?: string };

const apiBaseUrl = (process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:8002').replace(/\/+$/, '');
const apiPrefix = apiBaseUrl.endsWith('/api/v1') ? '' : '/api/v1';

async function postPasswordRecovery(path: string, body: Record<string, string>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${apiBaseUrl}${apiPrefix}${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const details: ApiError | null = await response.json().catch(() => null);
      let message = details?.error?.message || details?.message;
      if (!message && typeof details?.detail === 'string') message = details.detail;
      if (!message && Array.isArray(details?.detail)) {
        message = details.detail.map(item => item.msg || 'Invalid input').join('\n');
      }
      if (response.status === 404) {
        message = 'Password recovery API was not found. Check that your updated backend is running.';
      }
      throw new Error(message || `Password recovery request failed (${response.status}).`);
    }
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Request timed out. Check your backend connection and retry.');
    if (error instanceof TypeError) throw new Error('Cannot reach the backend. Check its address and ensure the server is running.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function validPassword(password: string): boolean {
  // Backend Supabase NewPassword policy: 8+ chars, lower/upper, digit, symbol.
  return password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z\d]/.test(password);
}

export default function ForgotPasswordRecoveryScreen({ onBack }: { onBack: () => void }) {
  const [stage, setStage] = useState<Stage>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const normalizedEmail = email.trim().toLowerCase();
  async function sendCode() {
    if (!/^[^\s@]+@nyu\.edu$/.test(normalizedEmail)) {
      Alert.alert('NYU email required', 'Enter the @nyu.edu email address associated with the account.');
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    try {
      await postPasswordRecovery('/auth/password/forgot', { email: normalizedEmail });
      // Generic response avoids disclosing whether an email is registered.
      setStage('code');
    } catch (error) {
      Alert.alert('Unable to send reset code', error instanceof Error ? error.message : 'Please retry.');
    } finally {
      setSubmitting(false);
    }
  }

  async function resetPassword() {
    if (!code.trim()) {
      Alert.alert('Missing code', 'Enter the code sent to your NYU email.');
      return;
    }
    if (!validPassword(password)) {
      Alert.alert('Password requirements', 'Use at least 8 characters with uppercase, lowercase, a number, and a symbol.');
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert('Passwords do not match', 'Enter the same password in both fields.');
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    try {
      await postPasswordRecovery('/auth/password/reset', {
        email: normalizedEmail,
        code: code.trim(),
        new_password: password,
      });
      setPassword('');
      setConfirmPassword('');
      setCode('');
      setStage('complete');
    } catch (error) {
      Alert.alert('Unable to reset password', error instanceof Error ? error.message : 'Please retry.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable accessibilityRole="button" accessibilityLabel="Back to login" onPress={onBack} style={styles.back}>
            <Text style={styles.backText}>‹  Back to Log In</Text>
          </Pressable>
          <View style={styles.brand}><Text style={styles.brandLabel}>VABO</Text></View>
          <Text style={styles.eyebrow}>ACCOUNT RECOVERY</Text>
          <Text style={styles.title}>{stage === 'complete' ? 'Password updated' : 'Forgot password?'}</Text>
          <Text style={styles.subtitle}>
            {stage === 'email' ? 'Enter your NYU email. We will send you a password reset code.' :
              stage === 'code' ? 'If the email belongs to an account, a recovery code has been sent. Check your inbox and spam folder.' :
              'Your password has been changed. Please log in with your new password.'}
          </Text>
          {stage !== 'complete' && (
            <>
              <Text style={styles.label}>NYU Email Address</Text>
              <TextInput
                style={[styles.field, stage === 'code' && styles.readonly]}
                value={email}
                onChangeText={setEmail}
                placeholder="netid@nyu.edu"
                placeholderTextColor="#A2A2AB"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                editable={stage === 'email' && !submitting}
                accessibilityLabel="Account NYU email"
              />
            </>
          )}
          {stage === 'code' && (
            <>
              <Text style={styles.label}>Reset Code</Text>
              <TextInput style={styles.field} value={code} onChangeText={setCode} placeholder="Enter emailed code"
                placeholderTextColor="#A2A2AB" autoCapitalize="none" autoCorrect={false}
                keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
                accessibilityLabel="Password reset verification code" />
              <Text style={styles.label}>New Password</Text>
              <TextInput style={styles.field} value={password} onChangeText={setPassword}
                placeholder="New password" placeholderTextColor="#A2A2AB" secureTextEntry
                autoCapitalize="none" autoCorrect={false} textContentType="newPassword" accessibilityLabel="New password" />
              <Text style={styles.hint}>8+ characters, including uppercase, lowercase, a number and a symbol.</Text>
              <Text style={styles.label}>Confirm New Password</Text>
              <TextInput style={styles.field} value={confirmPassword} onChangeText={setConfirmPassword}
                placeholder="Confirm new password" placeholderTextColor="#A2A2AB" secureTextEntry
                autoCapitalize="none" autoCorrect={false} textContentType="newPassword" accessibilityLabel="Confirm new password" />
            </>
          )}
          <Pressable accessibilityRole="button" disabled={submitting} style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={() => stage === 'email' ? void sendCode() : stage === 'code' ? void resetPassword() : onBack()}>
            {submitting ? <ActivityIndicator color="#FFFFFF" /> :
              <Text style={styles.buttonText}>{stage === 'email' ? 'Send Reset Code' : stage === 'code' ? 'Reset Password' : 'Back to Log In'}</Text>}
          </Pressable>
          {stage === 'code' && (
            <View style={styles.resendRow}>
              <Text style={styles.hint}>Didn't receive a code? </Text>
              <Pressable disabled={submitting} onPress={() => void sendCode()} accessibilityRole="button">
                <Text style={styles.resend}>Resend code</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1 },
  content: { paddingHorizontal: 26, paddingTop: 28, paddingBottom: 50 },
  back: { alignSelf: 'flex-start', paddingVertical: 12, marginBottom: 28 },
  backText: { fontSize: 14, color: '#53535B' },
  brand: { width: 42, height: 42, borderRadius: 10, backgroundColor: '#1B1B1D', alignItems: 'center', justifyContent: 'center', marginBottom: 30 },
  brandLabel: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  eyebrow: { fontSize: 11, color: '#9999A3', fontWeight: '700', letterSpacing: 2, marginBottom: 9 },
  title: { fontSize: 29, lineHeight: 37, color: '#1B1B1D', fontWeight: '700' },
  subtitle: { marginTop: 12, marginBottom: 20, fontSize: 14, lineHeight: 21, color: '#92929B' },
  label: { marginTop: 15, marginBottom: 8, fontSize: 13, fontWeight: '600', color: '#2A2A2E' },
  field: { height: 48, borderColor: '#E1E1E6', borderWidth: 1, borderRadius: 9, paddingHorizontal: 14, color: '#222225', fontSize: 15, backgroundColor: '#FFFFFF' },
  readonly: { backgroundColor: '#F5F5F7', color: '#777780' },
  hint: { marginTop: 7, fontSize: 12, lineHeight: 19, color: '#9B9BA4' },
  button: { height: 50, backgroundColor: '#1B1B1D', borderRadius: 9, marginTop: 30, alignItems: 'center', justifyContent: 'center' },
  buttonDisabled: { opacity: 0.65 },
  buttonText: { fontSize: 14, color: '#FFFFFF', fontWeight: '700' },
  resendRow: { flexDirection: 'row', alignItems: 'center', marginTop: 16 },
  resend: { fontSize: 12, fontWeight: '700', color: '#57068C' },
});
