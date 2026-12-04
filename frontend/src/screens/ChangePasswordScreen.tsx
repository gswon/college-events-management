import React, { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { profileApi } from '../services/profileApi';

type Props = { onBack: () => void };
export default function ChangePasswordScreen({ onBack }: Props) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit() {
    if (!current || next.length < 6 || next !== confirm) {
      Alert.alert('Check password', 'Enter your current password and matching new password (at least 6 characters).'); return;
    }
    setSaving(true);
    try {
      await profileApi.changePassword(current, next);
      setCurrent(''); setNext(''); setConfirm('');
      Alert.alert('Password updated', 'Your new password is now active.', [{ text: 'OK', onPress: onBack }]);
    } catch (err) { Alert.alert('Update failed', err instanceof Error ? err.message : 'Please try again.'); }
    finally { setSaving(false); }
  }
  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}><Pressable onPress={onBack}><Feather name="chevron-left" size={23} color="#171717" /></Pressable><Text style={styles.heading}>Reset Password</Text><View style={{ width: 24 }} /></View>
      <Text style={styles.label}>Current password</Text><TextInput style={styles.input} secureTextEntry value={current} onChangeText={setCurrent} autoCapitalize="none" />
      <Text style={styles.label}>New password</Text><TextInput style={styles.input} secureTextEntry value={next} onChangeText={setNext} autoCapitalize="none" />
      <Text style={styles.label}>Confirm new password</Text><TextInput style={styles.input} secureTextEntry value={confirm} onChangeText={setConfirm} autoCapitalize="none" />
      <Pressable onPress={() => void submit()} disabled={saving} style={[styles.submit, saving && { opacity: 0.6 }]}>{saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.submitText}>Update Password</Text>}</Pressable>
    </ScrollView>
  </KeyboardAvoidingView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFF' }, content: { paddingHorizontal: 22, paddingBottom: 40 },
  header: { paddingVertical: 22, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 25 },
  heading: { fontSize: 17, color: '#171717', fontWeight: '700' },
  label: { fontSize: 13, color: '#414146', marginBottom: 9 },
  input: { borderRadius: 10, borderWidth: 1, borderColor: '#E4E4E6', height: 46, paddingHorizontal: 13, marginBottom: 21, fontSize: 14, color: '#171717' },
  submit: { height: 48, backgroundColor: '#171717', borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  submitText: { color: '#FFF', fontWeight: '600', fontSize: 14 },
});
