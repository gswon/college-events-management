import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { getAccountProgram, saveAccountProgram } from '../services/accountProgram';
import { profileApi } from '../services/profileApi';

type Props = { onBack: () => void };
export default function AccountSettingsScreen({ onBack }: Props) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [program, setProgram] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<number | null>(null);
  useEffect(() => {
    let mounted = true;
    Promise.allSettled([profileApi.getMe()]).then(async ([me]) => {
      if (!mounted) return;
      if (me.status === 'fulfilled') {
        setFullName(me.value.display_name); setEmail(me.value.email); setUserId(me.value.id);
        try { const stored = await getAccountProgram(me.value.id); if (mounted) setProgram(stored || ''); } catch { /* Program remains optional. */ }
      }
      else Alert.alert('Profile unavailable', 'Could not fetch your current account details.');
    }).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  async function save() {
    const name = fullName.trim();
    if (!name || name.length > 50 || !email || userId === null) { Alert.alert('Invalid information', 'Enter a name (up to 50 characters).'); return; }
    setSaving(true);
    try {
      // Backend supports display_name; email and program are not editable profile fields.
      await profileApi.updateMe(name);
      await saveAccountProgram(userId, program);
      Alert.alert('Saved', 'Name updated on your account. Program is stored on this device only.', [{ text: 'OK', onPress: onBack }]);
    } catch (error) {
      Alert.alert('Save failed', error instanceof Error ? error.message : 'Unable to update account.');
    } finally { setSaving(false); }
  }
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}><Pressable onPress={onBack} style={styles.back}><Feather name="chevron-left" size={24} color="#191919" /></Pressable><Text style={styles.heading}>Account Settings</Text><View style={styles.back} /></View>
        <Text style={styles.section}>PERSONAL INFORMATION</Text>
        {loading ? <ActivityIndicator color="#171717" /> : <>
          <Text style={styles.label}>Full name</Text><TextInput style={styles.input} value={fullName} onChangeText={setFullName} autoCapitalize="words" />
          <Text style={styles.label}>NYU email (cannot be changed here)</Text><TextInput style={[styles.input, styles.readonly]} editable={false} value={email} />
          <Text style={styles.label}>Program (on this device)</Text><TextInput style={styles.input} value={program} onChangeText={setProgram} placeholder="e.g. Computer Science" />
          <Pressable style={[styles.button, saving && { opacity: 0.5 }]} disabled={saving} onPress={() => void save()}><Text style={styles.buttonText}>{saving ? 'Saving…' : 'Save Changes'}</Text></Pressable>
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' }, content: { paddingHorizontal: 22, paddingBottom: 48 },
  header: { height: 66, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  back: { width: 32, minHeight: 32, justifyContent: 'center' }, heading: { fontSize: 17, fontWeight: '700', color: '#181818' },
  section: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2, color: '#A2A9B8', marginBottom: 17 },
  label: { fontSize: 12, color: '#363636', marginBottom: 8 },
  input: { height: 44, borderWidth: 1, borderColor: '#E0E4EB', borderRadius: 11, paddingHorizontal: 14, color: '#242424', fontSize: 13, marginBottom: 18 },
  readonly: { backgroundColor: '#F5F5F6', color: '#8E929B' },
  button: { height: 45, borderRadius: 10, backgroundColor: '#171717', alignItems: 'center', justifyContent: 'center', marginTop: 7 },
  buttonText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
});
