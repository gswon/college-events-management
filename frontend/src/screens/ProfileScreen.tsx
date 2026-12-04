import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { calendarFriendsApi } from '../services/calendarFriendsApi';
import { profileApi } from '../services/profileApi';
import { getAccountProgram } from '../services/accountProgram';
import type { AuthUser } from '../services/authApi';

type Props = {
  onOpenFriends: () => void;
  onOpenAccountSettings: () => void;
  onOpenPassword: () => void;
  friendCount?: number;
  sessionUser: AuthUser;
  onLogout: () => Promise<void>;
};

const initialsFor = (s: string) => s.trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase() || 'NYU';

export default function ProfileScreen({ onOpenFriends, onOpenAccountSettings, onOpenPassword, friendCount = 0, sessionUser, onLogout }: Props) {
  const [name, setName] = useState(sessionUser.display_name);
  const [program, setProgram] = useState<string | null>(null);
  const [courses, setCourses] = useState<number | null>(null);
  const [events, setEvents] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    const now = new Date();
    const rangeEnd = new Date(now.getTime() + 90 * 86400000);
    Promise.allSettled([
      profileApi.getMe(),
      calendarFriendsApi.getMyCalendar(now.toISOString(), rangeEnd.toISOString()),
      getAccountProgram(sessionUser.id),
    ]).then(results => {
      if (!live) return;
      if (results[0].status === 'fulfilled') setName(results[0].value.display_name);
      if (results[1].status === 'fulfilled') {
        const items = results[1].value;
        setCourses(new Set(items.filter(x => x.type === 'CLASS').map(x => x.id ?? `${x.title}-${x.start_at}`)).size);
        setEvents(items.filter(x => x.type === 'PERSONAL' || x.type === 'EVENT').length);
      }
      if (results[2].status === 'fulfilled') setProgram(results[2].value);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [sessionUser.id]);

  function unavailable(title: string, message: string) { Alert.alert(title, message); }
  const rows = [
    { title: 'Friends', subtitle: `${friendCount} added · Search and add friends`, icon: 'users' as const, action: onOpenFriends },
    { title: 'Account Settings', subtitle: 'Name, NYU email and program', icon: 'settings' as const, action: onOpenAccountSettings },
    { title: 'Reset Password', subtitle: 'Update your account password', icon: 'lock' as const, action: onOpenPassword },
    { title: 'Notifications', subtitle: 'Push & email', icon: 'bell' as const, action: () => unavailable('Notifications', 'Notification preferences are not provided by the current Backend yet.') },
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.identity}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{initialsFor(name)}</Text></View>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.school}>New York University</Text>
        <Text style={styles.program}>{program || 'NYU Student'}</Text>
      </View>
      <View style={styles.stats}>
        <View style={styles.stat}><Text style={styles.statNumber}>{courses ?? (loading ? '···' : '—')}</Text><Text style={styles.statCaption}>Courses</Text></View>
        <View style={styles.statDivider} />
        <View style={styles.stat}><Text style={styles.statNumber}>{friendCount}</Text><Text style={styles.statCaption}>Shared</Text></View>
        <View style={styles.statDivider} />
        <View style={styles.stat}><Text style={styles.statNumber}>{events ?? (loading ? '···' : '—')}</Text><Text style={styles.statCaption}>Events</Text></View>
      </View>
      <Text style={styles.statsFootnote}>Courses and events in the next 90 days</Text>
      <Pressable style={styles.importButton} onPress={() => unavailable('Import Class Schedule', 'The Backend does not yet have a class timetable import API. No schedule was imported.')}>
        <Feather name="upload" size={17} color="#1C1C1E" />
        <Text style={styles.importText}>Import Class Schedule</Text>
      </Pressable>
      <View style={styles.rows}>
        {rows.map(row => <Pressable key={row.title} accessibilityRole="button" onPress={row.action} style={styles.row}>
          <View style={styles.rowIcon}><Feather name={row.icon} size={17} color="#56565A" /></View>
          <View style={styles.rowInfo}><Text style={styles.rowTitle}>{row.title}</Text><Text style={styles.rowSubtitle}>{row.subtitle}</Text></View>
          <Feather name="chevron-right" size={21} color="#C8C8CA" />
        </Pressable>)}
      </View>
      <Pressable style={styles.logout} accessibilityRole="button" onPress={() => Alert.alert('Log Out', 'Log out of this account?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log Out', style: 'destructive', onPress: () => { void onLogout(); } },
      ])}><Text style={styles.logoutText}>Log Out</Text></Pressable>
      {loading && <ActivityIndicator style={styles.activity} color="#1C1C1E" />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFF' },
  content: { paddingHorizontal: 20, paddingTop: 33, paddingBottom: 50 },
  identity: { alignItems: 'center', paddingTop: 6, paddingBottom: 18 },
  avatar: { width: 66, height: 66, borderRadius: 33, backgroundColor: '#171717', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 16, fontWeight: '600', color: '#FFF' },
  name: { fontSize: 20, color: '#171717', fontWeight: '700', marginTop: 15 },
  school: { fontSize: 13, color: '#7E8593', marginTop: 7 },
  program: { fontSize: 11, color: '#A7ADB9', marginTop: 5 },
  stats: { marginTop: 0, borderTopWidth: 1, borderTopColor: '#F0F0F1', paddingTop: 18, flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center', gap: 6 },
  statNumber: { fontWeight: '700', fontSize: 16, color: '#171717' },
  statCaption: { color: '#9EA5B2', fontSize: 11 },
  statDivider: { height: 35, width: 1, backgroundColor: '#F2F2F3' },
  statsFootnote: { fontSize: 10, textAlign: 'center', color: '#BABDC5', marginTop: 10 },
  importButton: { height: 47, borderWidth: 1, borderRadius: 15, borderColor: '#E6E6E9', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10, marginTop: 19, marginBottom: 26 },
  importText: { color: '#262629', fontSize: 13, fontWeight: '600' },
  rows: { marginTop: 0 },
  row: { minHeight: 68, borderBottomColor: '#F3F3F4', borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 13 },
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#F4F4F5', alignItems: 'center', justifyContent: 'center' },
  rowInfo: { flex: 1, gap: 5 },
  rowTitle: { fontSize: 14, color: '#242426', fontWeight: '500' },
  rowSubtitle: { color: '#A1A8B3', fontSize: 11 },
  logout: { borderWidth: 1, borderColor: '#E7E7EA', borderRadius: 12, paddingVertical: 14, marginTop: 29, alignItems: 'center' },
  logoutText: { color: '#A8464C', fontSize: 13, fontWeight: '600' },
  activity: { marginTop: 14 },
});
