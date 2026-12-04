import ProfileScreen from './src/screens/ProfileScreen';
import AccountSettingsScreen from './src/screens/AccountSettingsScreen';
import { calendarFriendsApi } from './src/services/calendarFriendsApi';
import FriendsScreen from './src/screens/FriendsScreen';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CampusEvent } from './src/data/events';
import { Linking } from 'react-native';
import { fetchNyuOfficialEvents, OFFICIAL_CALENDAR } from './src/services/nyuOfficialEvents';
import ChangePasswordScreen from './src/screens/ChangePasswordScreen';
import { createApi } from './src/services/api';
import CalendarScreen from './src/screens/CalendarScreen';
import AuthScreen from './src/screens/AuthRecoveryBoundary';
import type { AuthSession } from './src/services/authApi';
import { refreshSession, getSession, logoutSession } from './src/services/authSession';

// Keep the same API configuration you were using previously.
declare const process: { env: { EXPO_PUBLIC_API_BASE_URL?: string } };

const api = createApi(
  process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:8002',
  () => undefined
);

type ApiEvent = CampusEvent & {
  status?: 'ACTIVE' | 'CANCELLED' | 'HIDDEN';
  category?: string | null;
  end_at?: string | null;
  source?: 'nyu-calendar';
  source_url?: string;
};
type Filter = 'All Events' | 'Career' | 'Social' | 'Academic' | 'Athletics' | 'Other';
const filters: Filter[] = ['All Events', 'Career', 'Social', 'Academic', 'Athletics', 'Other'];

function dayStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function validDate(value: unknown): Date | null {
  if (typeof value !== 'string' && !(value instanceof Date)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function prettyDate(date: Date, weekday = true) {
  return new Intl.DateTimeFormat('en-US', {
    ...(weekday ? { weekday: 'long' as const } : {}),
    month: 'long',
    day: 'numeric',
  }).format(date);
}

function headingDate(date: Date) {
  return prettyDate(date);
}

function greeting(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning,';
  if (hour < 17) return 'Good afternoon,';
  return 'Good evening,';
}

function getCategory(event: ApiEvent): Exclude<Filter, 'All Events'> {
  const raw = String(event.category ?? '').toUpperCase();

  // Prefer the category assigned by the Backend.
  const backendCategories: Record<string, Exclude<Filter, 'All Events'>> = {
    CAREER: 'Career',
    SOCIAL: 'Social',
    ACADEMIC: 'Academic',
    SPORTS: 'Athletics',
    OTHER: 'Other',
    ARTS: 'Other',
    WELLNESS: 'Other',
  };

  if (backendCategories[raw]) {
    return backendCategories[raw];
  }

  // Fallback for older event data without a recognized category code.
  const title = event.title.toLowerCase();
  const value = `${raw.toLowerCase()} ${title}`;
  if (/career|job|recruit|intern|networking|employ/.test(value)) return 'Career';
  if (/sport|athlet|soccer|basketball|volleyball|tennis|game vs|match/.test(value)) return 'Athletics';
  if (/academic|lecture|research|seminar|workshop|faculty|study|science|ai guest/.test(value)) return 'Academic';
  if (/social|party|grooves|mixer|community|coffee chat|club/.test(value)) return 'Social';
  return 'Other';
}

function eventTime(event: ApiEvent) {
  if (event.is_all_day) return 'All day';
  const start = validDate(event.start_at);
  if (!start) return 'Time TBA';
  const formatter = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
  const end = validDate(event.end_at);
  if (!end || end.getTime() <= start.getTime()) return formatter.format(start);
  return `${formatter.format(start)}–${formatter.format(end)}`;
}

function groupLabel(date: Date, now: Date) {
  const dayDiff = Math.round((dayStart(date).getTime() - dayStart(now).getTime()) / 86400000);
  if (dayDiff === 0) return 'Today';
  if (dayDiff === 1) return 'Tomorrow';
  return prettyDate(date, false);
}

function EventCard({ event }: { event: ApiEvent }) {
  const category = getCategory(event);
  const isCancelled = event.status === 'CANCELLED';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${category}`}
      onPress={() => event.source === 'nyu-calendar' && event.source_url
        ? void Linking.openURL(event.source_url).catch(() => Alert.alert('Open NYU Calendar', OFFICIAL_CALENDAR))
        : Alert.alert(event.title, `${eventTime(event)}\n${event.location_name || 'Location TBA'}`)}
      style={({ pressed }) => [styles.eventRow, pressed && { opacity: 0.6 }]}
    >
      <View style={styles.eventContent}>
        <Text style={styles.eventTitle}>{isCancelled ? `[Cancelled] ${event.title}` : event.title}</Text>
        <View style={styles.categoryTag}><Text style={styles.categoryText}>{category}</Text></View>
        <Text style={styles.eventTime}>{eventTime(event)}</Text>
        <Text style={styles.eventLocation}>{event.location_name || 'Location TBA'}</Text>
      </View>
      <Feather name="chevron-right" size={22} color="#B0B0B5" />
    </Pressable>
  );
}

type Screen = 'Home' | 'Calendar' | 'Profile' | 'Friends' | 'Settings' | 'Password';

function BottomNavigation({
  activeScreen,
  onChangeScreen,
}: {
  activeScreen: Screen;
  onChangeScreen: (screen: Screen) => void;
}) {
  const { bottom } = useSafeAreaInsets();

  const tabs = [
    { label: 'Home', icon: 'home' },
    { label: 'Calendar', icon: 'calendar' },
    { label: 'Profile', icon: 'user' },
  ] as const;

  return (
    <View style={[styles.tabBar, { paddingBottom: Math.max(bottom, 10) }]}>
      {tabs.map(tab => {
        const selected = tab.label === activeScreen || (tab.label === 'Profile' && (activeScreen === 'Friends' || activeScreen === 'Settings' || activeScreen === 'Password'));

        return (
          <Pressable
            key={tab.label}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={styles.tab}
            onPress={() => onChangeScreen(tab.label)}
          >
            <Feather
              name={tab.icon}
              size={25}
              color={selected ? '#171717' : '#B6B6BA'}
            />
            <Text style={[styles.tabText, selected && styles.selectedTabText]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function MainApp({ session, onLogout }: { session: AuthSession; onLogout: () => Promise<void> }) {
  const [activeScreen, setActiveScreen] = useState<Screen>('Home');
  const [friendCount, setFriendCount] = useState(0);

  useEffect(() => {
    if (activeScreen !== 'Profile') return;
    let active = true;

    calendarFriendsApi.getFriends()
      .then((friends) => {
        if (active) setFriendCount(friends.length);
      })
      .catch((error) => {
        console.error('Failed to load friend count:', error);
      });

    return () => {
      active = false;
    };
  }, [activeScreen]);
  const [now, setNow] = useState(() => new Date());
  const [events, setEvents] = useState<ApiEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('All Events');
  const [filterOpen, setFilterOpen] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const range = useRef<{ start: Date; end: Date } | null>(null);

  async function loadEvents(mode: 'initial' | 'refresh' | 'more') {
    if (activeRequest.current || (mode === 'more' && !nextCursor)) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError(null);
    setLoading(mode === 'initial');
    setRefreshing(mode === 'refresh');
    setLoadingMore(mode === 'more');

    if (mode === 'initial') {
      setEvents([]);
      setNextCursor(null);
    }

    if (mode !== 'more') {
      const start = dayStart(new Date());
      const end = new Date(start.getTime() + 31 * 86400000);
      range.current = { start, end };
      setNow(new Date());
    }
    const currentRange = range.current!;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const backendCategory: Record<string, string> = {
        Career: 'CAREER',
        Social: 'SOCIAL',
        Academic: 'ACADEMIC',
        Athletics: 'SPORTS',
      };

      // "Other" includes several backend categories, so keep
      // client-side filtering for that option for now.
      const categoryCode = backendCategory[filter];

      const page = await api.events(
        currentRange.start,
        currentRange.end,
        mode === 'more' ? nextCursor ?? undefined : undefined,
        controller.signal,
        categoryCode,
      );

      if (activeRequest.current !== controller) return;

      // When local MySQL has no imported campus events, display NYU's public
      // LiveWhale calendar feed instead. This does NOT insert into MySQL.
      const incoming: ApiEvent[] = page.items.length === 0 && mode !== 'more'
        ? await fetchNyuOfficialEvents(controller.signal)
        : page.items as ApiEvent[];
      if (activeRequest.current !== controller) return;
      setEvents(previous => {
        if (mode !== 'more') return incoming;
        const unique = new Map(previous.map(event => [event.id, event]));
        incoming.forEach(event => unique.set(event.id, event));
        return [...unique.values()];
      });
      setNextCursor(incoming.some(item => item.source === 'nyu-calendar') ? null : page.next_cursor);
    } catch (err) {
      if (activeRequest.current !== controller) return;
      setError(controller.signal.aborted
        ? 'The request timed out. Please try again.'
        : err instanceof Error ? err.message : 'Unable to load events.');
    } finally {
      clearTimeout(timeout);
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }

  useEffect(() => {
    void loadEvents('initial');
    return () => {
      const controller = activeRequest.current;
      activeRequest.current = null;
      controller?.abort();
    };
  }, [filter]);

  const from = dayStart(now).getTime();
  const until = from + 31 * 86400000;
  const visible = events
    .filter(event => event.status !== 'HIDDEN')
    .filter(event => {
      const date = validDate(event.start_at);
      return date !== null && date.getTime() >= from && date.getTime() < until;
    })
    .filter(event => filter === 'All Events' || getCategory(event) === filter)
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  const grouped: { key: string; date: Date; items: ApiEvent[] }[] = [];
  visible.forEach(event => {
    const date = validDate(event.start_at)!;
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    const last = grouped[grouped.length - 1];
    if (last?.key === key) last.items.push(event);
    else grouped.push({ key, date, items: [event] });
  });

  return (
  <SafeAreaProvider>
    <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {activeScreen === 'Settings' ? (
  <AccountSettingsScreen onBack={() => setActiveScreen('Profile')} />
) : activeScreen === 'Password' ? (
  <ChangePasswordScreen onBack={() => setActiveScreen('Profile')} />
) : activeScreen === 'Friends' ? (
  <FriendsScreen onBack={() => setActiveScreen('Profile')} />
) : activeScreen === 'Calendar' ? (
  <CalendarScreen currentUserId={session.user.id} onOpenFriends={() => setActiveScreen('Friends')} />
) : activeScreen === 'Profile' ? (
  <ProfileScreen
    sessionUser={session.user}
    onLogout={onLogout}
    onOpenAccountSettings={() => setActiveScreen('Settings')}
    onOpenPassword={() => setActiveScreen('Password')}
    onOpenFriends={() => setActiveScreen('Friends')}
    friendCount={friendCount}
  />
) : (
  <ScrollView
  style={styles.scroll}
  contentContainerStyle={styles.scrollContent}
  refreshControl={
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => void loadEvents('refresh')}
      tintColor="#57068C"
    />
  }
>
          <View style={styles.topHeader}>
            <View style={styles.greetingWrap}>
              <Text style={styles.topDate}>{headingDate(now)}</Text>
              <Text style={styles.greeting}>{greeting(now)}{'\n'}Welcome to NYU</Text>
            </View>
            <View style={styles.avatar}><Text style={styles.avatarText}>NYU</Text></View>
          </View>

          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeading}>
              <Text style={styles.eyebrow}>CAMPUS EVENTS</Text>
              <Text style={styles.sectionTitle}>Upcoming Events</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Filter events: ${filter}`}
              onPress={() => setFilterOpen(value => !value)}
              style={styles.filterButton}
            >
              <Text style={styles.filterButtonText}>{filter}</Text>
              <Feather name={filterOpen ? 'chevron-up' : 'chevron-down'} size={18} color="#6C6C73" />
            </Pressable>
          </View>

          {filterOpen && (
            <View style={styles.filterList}>
              {filters.map(option => (
                <Pressable
                  key={option}
                  style={styles.filterOption}
                  onPress={() => { setFilter(option); setFilterOpen(false); }}
                >
                  <Text style={[styles.filterOptionText, filter === option && styles.filterOptionSelected]}>{option}</Text>
                  {filter === option && <Feather name="check" size={18} color="#57068C" />}
                </Pressable>
              ))}
            </View>
          )}

          <View style={styles.sectionRule} />

          {loading && (
            <View style={styles.message}><ActivityIndicator color="#57068C" /><Text style={styles.messageText}>Loading events…</Text></View>
          )}
          {error && (
            <View style={styles.message}>
              <Text style={styles.error}>{error}</Text>
              <Pressable style={styles.retryButton} onPress={() => void loadEvents('refresh')}><Text style={styles.retryText}>Try again</Text></Pressable>
            </View>
          )}
          {!loading && !error && grouped.length === 0 && (
            <Text style={styles.emptyText}>No upcoming events match this filter. Check NYU's full events calendar below.</Text>
          )}

          {!loading && !error && grouped.map(group => (
            <View key={group.key} style={styles.dayGroup}>
              <View style={styles.dayHeader}>
                <Text style={styles.dayHeading}>{groupLabel(group.date, now)}</Text>
                <Text style={styles.dayDate}>{prettyDate(group.date)}</Text>
              </View>
              {group.items.map(event => <EventCard key={event.id} event={event} />)}
            </View>
          ))}

          <Pressable style={styles.officialLink} onPress={() => void Linking.openURL(OFFICIAL_CALENDAR)} accessibilityRole="link">
            <Text style={styles.officialLinkText}>Browse all events on NYU Calendar</Text>
            <Feather name="external-link" size={15} color="#686873" />
          </Pressable>
          {nextCursor && !loading && !error && (
            <Pressable
              style={styles.loadMoreButton}
              disabled={loadingMore || refreshing}
              onPress={() => void loadEvents('more')}
            >
              {loadingMore ? <ActivityIndicator color="#57068C" /> : <Text style={styles.loadMoreText}>Load more events</Text>}
            </Pressable>
          )}
      </ScrollView>
      )}
      <BottomNavigation
        activeScreen={activeScreen}
        onChangeScreen={setActiveScreen}
      />
    </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 56 },
  topHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  greetingWrap: { flex: 1, paddingRight: 8 },
  topDate: { fontSize: 15, lineHeight: 22, color: '#9797A0', fontWeight: '500' },
  greeting: { fontSize: 27, lineHeight: 34, color: '#1C1C1E', fontWeight: '700', marginTop: 10, letterSpacing: -0.8 },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#171717', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },
  sectionHeader: { marginTop: 46, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 },
  sectionHeading: { flexShrink: 1 },
  eyebrow: { color: '#92929D', fontSize: 11, fontWeight: '700', letterSpacing: 1.7, marginBottom: 8 },
  sectionTitle: { color: '#171717', fontSize: 25, lineHeight: 32, fontWeight: '700', letterSpacing: -0.9 },
  filterButton: { minWidth: 113, paddingHorizontal: 12, height: 40, borderWidth: 1, borderColor: '#E1E1E6', borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  filterButtonText: { fontSize: 12, color: '#3B3B40', fontWeight: '500', flexShrink: 1 },
  filterList: { borderWidth: 1, borderColor: '#E7E7EB', borderRadius: 10, marginTop: 12, overflow: 'hidden' },
  filterOption: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 15, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#EBEBEF' },
  filterOptionText: { color: '#424247', fontSize: 14 },
  filterOptionSelected: { color: '#57068C', fontWeight: '700' },
  sectionRule: { borderBottomWidth: 1, borderBottomColor: '#EBEBEE', marginTop: 24 },
  dayGroup: { marginTop: 33 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#EBEBEE', paddingBottom: 14 },
  dayHeading: { color: '#242428', fontSize: 19, fontWeight: '700' },
  dayDate: { color: '#9C9CA6', fontSize: 12 },
  eventRow: { minHeight: 135, paddingHorizontal: 2, paddingTop: 19, paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: '#EBEBEE', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eventContent: { flex: 1, paddingRight: 10 },
  eventTitle: { fontSize: 16, lineHeight: 22, color: '#242428', fontWeight: '600' },
  categoryTag: { borderWidth: 1, borderColor: '#E1E1E6', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start', marginTop: 8, marginBottom: 8 },
  categoryText: { color: '#85858D', fontSize: 11, lineHeight: 16 },
  eventTime: { fontSize: 13, color: '#484850', fontWeight: '500', marginBottom: 5 },
  eventLocation: { fontSize: 12, color: '#9C9CA6', lineHeight: 18 },
  tabBar: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#EAEAEF', paddingTop: 12 },
  tab: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 4 },
  tabText: { fontSize: 12, color: '#9D9DA4' },
  selectedTabText: { color: '#1C1C1E', fontWeight: '600' },
  message: { alignItems: 'center', paddingVertical: 30, gap: 12 },
  messageText: { color: '#888891', fontSize: 13 },
  error: { color: '#B42318', textAlign: 'center', fontSize: 13 },
  retryButton: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#F4ECFA', borderRadius: 8 },
  retryText: { color: '#57068C', fontWeight: '600' },
  emptyText: { paddingTop: 36, color: '#92929D', fontSize: 14, textAlign: 'center' },
  loadMoreButton: { alignItems: 'center', padding: 16, marginTop: 14 },
  loadMoreText: { color: '#57068C', fontSize: 14, fontWeight: '600' },
  officialLink: { marginTop: 28, padding: 16, borderRadius: 9, borderWidth: 1, borderColor: '#E7E7EB', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 },
  officialLinkText: { fontSize: 12, fontWeight: '600', color: '#686873' },
});


export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        const restored = await refreshSession();
        if (active) {
          setSession(restored);
        }
      } catch (error) {
        console.warn('Unable to refresh session:', error);
        // On network failure, keep the local session and allow an API retry.
        const stored = await getSession();
        if (active) setSession(stored);
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    }

    void restoreSession();

    return () => {
      active = false;
    };
  }, []);

  if (checkingSession) {
    return (
      <SafeAreaProvider>
        <View style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: '#FFFFFF',
        }}>
          <ActivityIndicator size="large" color="#57068C" />
        </View>
      </SafeAreaProvider>
    );
  }

  if (!session) {
    return (
      <SafeAreaProvider>
        <AuthScreen onAuthenticated={setSession} />
      </SafeAreaProvider>
    );
  }

  async function handleLogout() {
    try {
      await logoutSession();
    } catch (error) {
      console.warn('Remote logout failed; local session cleared:', error);
    } finally {
      setSession(null);
    }
  }

  return <MainApp key={session.user.id} session={session} onLogout={handleLogout} />;
}
