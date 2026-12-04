import AddEventScreen, { type PersonalEvent } from './AddEventScreen';
import FriendProfileSheet from './FriendProfileSheet';
import { getFriendColors } from '../services/friendColors'; // VABO_FIGMA_FRIEND_PASTELS_V1
import { useEffect, useRef, useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Feather } from '@expo/vector-icons';

import { createApi } from '../services/api';
import { calendarFriendsApi, type CalendarItem, type UserCalendar } from '../services/calendarFriendsApi';
import type { CampusEvent } from '../data/events';

// VABO_FRIEND_QA_PASTEL_V2: temporary visual-only friends; NEVER send these IDs to the API.
declare const __DEV__: boolean;
const VABO_QA_FRIEND_NAMES = [
  'Maya Chen', 'Leo Martinez', 'Priya Shah', 'Sarah Lee', 'Daniel Park',
  'Emily Chen', 'Alex Kim', 'Michelle Wang', 'Fake Friend Nine', 'Fake Friend Ten',
] as const;

declare const process: { env: { EXPO_PUBLIC_API_BASE_URL?: string } };
const api = createApi(process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:8002', () => undefined);

type CalendarEvent = CampusEvent & {
  end_at?: string | null;
  status?: 'ACTIVE' | 'CANCELLED' | 'HIDDEN';
};

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getEventDate(event: CalendarEvent) {
  const date = new Date(event.start_at);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatEventTime(event: CalendarEvent) {
  if (event.is_all_day) return 'All day';

  const start = getEventDate(event);
  if (!start) return 'Time TBA';

  const formatter = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  const end = event.end_at ? new Date(event.end_at) : null;

  return end && !Number.isNaN(end.getTime())
    ? `${formatter.format(start)}–${formatter.format(end)}`
    : formatter.format(start);
}

// Friend dots and avatar initials share exactly the same accent from the approved design.
// VABO_FIGMA_FRIENDS_CALENDAR_QA_V4: Figma Friends Calendar avatar states.
// Selected: pale tint + thin distinct outline. Unselected: neutral gray, no ring.
// Exact sample colors came from the supplied October Figma screenshot.
const VABO_CALENDAR_FIGMA_AVATARS: Record<string, { fill: string; outline: string }> = {
  'maya chen': { fill: '#F4FAFC', outline: '#91BDD0' },
  'leo martinez': { fill: '#FFF8F5', outline: '#D8AA94' },
  'priya shah': { fill: '#F6FAF8', outline: '#A9C8B8' },
  'sarah lee': { fill: '#FCF6F8', outline: '#D9B2C2' },
  'daniel park': { fill: '#FCFAF5', outline: '#D4C198' },
  'emily chen': { fill: '#F3FAFB', outline: '#9DCBD0' },
  'alex kim': { fill: '#F4F9FC', outline: '#A9C5D6' },
  'michelle wang': { fill: '#FDF7F4', outline: '#DEB9A5' },
};
function vaboCalendarFriendAvatarColors(name: string) {
  const base = getFriendColors(name);
  return VABO_CALENDAR_FIGMA_AVATARS[name.trim().toLowerCase()] ?? {
    fill: base.background,
    outline: base.accent,
  };
}

function getFriendAccent(friends: { id: number; name: string }[], friendId: number): string {
  const person = friends.find(friend => friend.id === friendId);
  return getFriendColors(person?.name ?? `Friend ${friendId}`).accent;
}

// Shared-event blocks can cross midnight. The same overlap rule drives both
// the dots on a date and the schedule shown when that date is selected.
function overlapsCalendarDay(item: CalendarItem, dayStart: Date, dayEnd: Date): boolean {
  const start = new Date(item.start_at);
  if (!Number.isFinite(start.getTime())) return false;
  const rawEnd = new Date(item.end_at);
  const end = Number.isFinite(rawEnd.getTime()) && rawEnd > start
    ? rawEnd
    : new Date(start.getTime() + 1);
  return start < dayEnd && end > dayStart;
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function formatMonth(date: Date) {
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

function formatSelectedDate(date: Date) {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

type CalendarScreenProps = {
  onOpenFriends: () => void;
  currentUserId: number;
};

export default function CalendarScreen({
  onOpenFriends,
  currentUserId,
}: CalendarScreenProps) {
  const [selectedDate, setSelectedDate] = useState(new Date());

  const [visibleMonth, setVisibleMonth] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );

  const [activeTab, setActiveTab] = useState<'My Calendar' | 'Friends'>(
    'My Calendar'
  );
  // VABO_FRIEND_QA_PASTEL_V2: transient UI-only preview, no server data or storage changes.
  const [friendQaOpen, setFriendQaOpen] = useState(false);
  const [friendQaCount, setFriendQaCount] = useState(0);
  const [friendQaDate, setFriendQaDate] = useState<Date | null>(null);
  // VABO_FRIEND_QA_SCHEDULES_V3: these negative IDs never reach the backend.
  const [friendQaSelectedIds, setFriendQaSelectedIds] = useState<number[]>([]);

  const [showAddEvent, setShowAddEvent] = useState(false);
  const [lastSavedEventId, setLastSavedEventId] = useState<string | null>(null);
  const [showSavedBanner, setShowSavedBanner] = useState(false);

  useEffect(() => {
    if (lastSavedEventId === null) return;

    const bannerTimer = setTimeout(() => {
      setShowSavedBanner(false);
    }, 3000);

    const highlightTimer = setTimeout(() => {
      setLastSavedEventId(null);
    }, 5000);

    return () => {
      clearTimeout(bannerTimer);
      clearTimeout(highlightTimer);
    };
  }, [lastSavedEventId]);
  const [profileFriend, setProfileFriend] = useState<{ id: number; name: string } | null>(null);
  const [editingEvent, setEditingEvent] = useState<PersonalEvent | null>(null);
  // Legacy device-only events are intentionally not displayed in authenticated accounts.
  // Original local data remains untouched in device storage.
  const personalEvents: PersonalEvent[] = [];
  const [overlayFriends, setOverlayFriends] = useState<
    { id: number; name: string }[]
  >([]);
  const [selectedFriendIds, setSelectedFriendIds] = useState<number[]>([]);
  // Auto-select accepted friends on entry, but preserve deliberate user changes.
  const friendSelectionTouched = useRef(false);
  const [overlayItems, setOverlayItems] = useState<
    { userId: number; name: string; item: import('../services/calendarFriendsApi').CalendarItem }[]
  >([]);
  const [overlayLoading, setOverlayLoading] = useState(false);
  const [overlayError, setOverlayError] = useState<string | null>(null);
  const [backendEvents, setBackendEvents] = useState<PersonalEvent[]>([]);
  const allPersonalEvents = [...personalEvents, ...backendEvents];
  function hasPersonalEvent(day: number) {
  const date = new Date(year, month, day);

  return allPersonalEvents.some((event) =>
    isSameDay(new Date(event.start_at), date)
  );
}
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();

  // Load signed-in user calendar entries from the authenticated Backend.
  useEffect(() => {
    let active = true;

    async function loadBackendEvents() {
      try {
        const start = new Date(year, month, 1).toISOString();
        const end = new Date(year, month + 1, 1).toISOString();

        const items = await calendarFriendsApi.getMyCalendar(start, end);

        const mapped: PersonalEvent[] = items
          .filter(
            (item) =>
              item.type === 'PERSONAL' &&
              item.id !== undefined &&
              typeof item.title === 'string'
          )
          .map((item) => ({
            id: `backend-${item.id}`,
            title: item.title!,
            start_at: item.start_at,
            end_at: item.end_at,
            is_all_day: item.is_all_day ?? false,
            location: item.location ?? '',
            notes: '',
          }));

        if (active) {
          setBackendEvents(mapped);
        }
      } catch (error) {
        console.error('Failed to load Backend calendar:', error);
        if (active) {
          setBackendEvents([]);
        }
      }
    }

    setBackendEvents([]);
    void loadBackendEvents();

    return () => {
      active = false;
    };
  }, [year, month]);


  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const calendarDays: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  useEffect(() => {
  const controller = new AbortController();

  async function fetchMonthEvents() {
    setLoading(true);
    setError(null);
    setEvents([]);

    try {
      const start = new Date(year, month, 1);
      const end = new Date(year, month + 1, 1);

      const allEvents: CalendarEvent[] = [];
      const seenCursors = new Set<string>();

      let cursor: string | undefined;
      let finished = false;

      for (let pageNumber = 0; pageNumber < 50; pageNumber++) {
        const page = await api.events(
          start,
          end,
          cursor,
          controller.signal
        );

        allEvents.push(...(page.items as CalendarEvent[]));

        if (!page.next_cursor) {
          finished = true;
          break;
        }

        if (seenCursors.has(page.next_cursor)) {
          throw new Error('Event pagination did not advance.');
        }

        seenCursors.add(page.next_cursor);
        cursor = page.next_cursor;
      }

      if (!finished) {
        throw new Error('Too many event pages to load.');
      }

      if (!controller.signal.aborted) {
        const unique = new Map(
          allEvents.map(event => [event.id, event])
        );

        setEvents(
          [...unique.values()].filter(
            event => event.status !== 'HIDDEN'
          )
        );
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load events.'
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }

  void fetchMonthEvents();

  return () => controller.abort();
}, [year, month]);

const selectedEvents = events
  .filter(event => {
    const date = getEventDate(event);
    return date !== null && isSameDay(date, selectedDate);
  })
  .sort(
    (a, b) =>
      new Date(a.start_at).getTime() -
      new Date(b.start_at).getTime()
  );

  useEffect(() => {
    if (activeTab !== 'Friends') return;

    let active = true;

    calendarFriendsApi.getFriends()
      .then((friends) => {
        if (!active) return;

        const available = friends.map((friend) => ({
          id: friend.user.id,
          name: friend.user.display_name,
        }));

        setOverlayFriends(available);
        setSelectedFriendIds((previous) => {
          const availableIds = available.slice(0, 10).map(friend => friend.id);
          // A fresh Friends Calendar must actually request friends' schedules;
          // otherwise the old empty default showed no date markers.
          if (!friendSelectionTouched.current) return availableIds;
          return previous.filter(id => available.some(friend => friend.id === id));
        });
      })
      .catch((err) => {
        if (active) {
          setOverlayError(
            err instanceof Error ? err.message : 'Could not load friends.'
          );
        }
      });

    return () => { active = false; };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'Friends' || selectedFriendIds.length === 0) {
      setOverlayItems([]);
      setOverlayLoading(false);
      setOverlayError(null);
      return;
    }

    let active = true;
    setOverlayLoading(true);
    setOverlayError(null);
    // Clear stale markers immediately when the selected set or month changes.
    setOverlayItems([]);

    const start = new Date(year, month, 1).toISOString();
    const end = new Date(year, month + 1, 1).toISOString();

    async function loadFriendsOverlay() {
      let calendars: UserCalendar[] = [];
      let overlayFailure: unknown = null;
      try {
        calendars = await calendarFriendsApi.getCalendarOverlay(selectedFriendIds, start, end);
        if (!Array.isArray(calendars)) calendars = [];
      } catch (error) {
        overlayFailure = error;
      }

      if (!active) return;
      const selected = new Set(selectedFriendIds);
      const byId = new Map<number, CalendarItem[]>();
      for (const calendar of calendars) {
        if (Array.isArray(calendar.items)) byId.set(calendar.user_id, calendar.items);
      }

      // Some backends omit friends with empty/partial overlay responses.
      // The individual calendar endpoint is the same authorized, sharing-aware
      // API used by FriendCalendarScreen, so use it only as a fallback.
      const missing = selectedFriendIds.filter(id => !(byId.get(id)?.length));
      let fallbackSucceeded = false;
      if (missing.length > 0) {
        const results = await Promise.allSettled(
          missing.map(id => calendarFriendsApi.getFriendCalendar(id, start, end))
        );
        if (!active) return;
        results.forEach((result, index) => {
          if (result.status === 'fulfilled' && Array.isArray(result.value)) {
            fallbackSucceeded = true;
            byId.set(missing[index], result.value);
          }
        });
      }

      if (overlayFailure && !fallbackSucceeded) {
        throw overlayFailure;
      }

      const allCalendars: UserCalendar[] = [
        ...calendars.filter(calendar => calendar.user_id === currentUserId),
        ...selectedFriendIds.map(id => ({ user_id: id, items: byId.get(id) ?? [] })),
      ];

      const combined = allCalendars
        .filter(calendar => calendar.user_id === currentUserId || selected.has(calendar.user_id))
        .flatMap(calendar => {
          const isMine = calendar.user_id === currentUserId;
          const friend = overlayFriends.find(item => item.id === calendar.user_id);
          return calendar.items.map(item => ({
            userId: calendar.user_id,
            name: isMine ? 'My calendar' : friend?.name ?? `User ${calendar.user_id}`,
            item,
          }));
        });
      if (active) setOverlayItems(combined);
    }

    void loadFriendsOverlay()
      .catch(error => {
        if (!active) return;
        setOverlayError(error instanceof Error ? error.message : 'Could not load schedules.');
        setOverlayItems([]);
      })
      .finally(() => {
        if (active) setOverlayLoading(false);
      });

    return () => { active = false; };
  }, [activeTab, year, month, selectedFriendIds, overlayFriends, currentUserId]);

  // VABO_FRIEND_QA_SCHEDULES_V3: strictly local, deterministic test data.
  // Negative IDs and simulated events are NEVER passed to calendarFriendsApi.
  const friendQaActive = __DEV__ && activeTab === 'Friends' && friendQaCount > 0 && friendQaDate !== null;
  const friendQaFriends = Array.from({ length: friendQaCount }, (_, index) => ({
    id: -(index + 1),
    name: VABO_QA_FRIEND_NAMES[index],
  }));
  const friendsForCalendar = friendQaActive ? friendQaFriends : overlayFriends;
  const friendIdsForCalendar = friendQaActive ? friendQaSelectedIds : selectedFriendIds;
  const friendQaEntries: { userId: number; name: string; item: CalendarItem }[] = [];
  if (friendQaActive && friendQaDate !== null) {
    const anchor = friendQaDate;
    // Sample classes are intentionally spread across a few days, including
    // multiple friends at the SAME time, so the schedule list is testable.
    const templates: { title: string; kind: CalendarItem['type']; location: string; hour: number; minute: number; duration: number }[] = [
      { title: 'Computer Science Lecture', kind: 'CLASS', location: 'Courant Institute · Room 101', hour: 10, minute: 0, duration: 90 },
      { title: 'Economics Seminar', kind: 'CLASS', location: 'Bobst Library', hour: 10, minute: 30, duration: 75 },
      { title: 'Team Project Meeting', kind: 'PERSONAL', location: 'Kimmel Center', hour: 11, minute: 0, duration: 60 },
      { title: 'Lab Session', kind: 'CLASS', location: 'NYU Science Building', hour: 10, minute: 0, duration: 120 },
      { title: 'Office Hours', kind: 'PERSONAL', location: 'Silver Center', hour: 13, minute: 15, duration: 45 },
      { title: 'Study Group', kind: 'EVENT', location: 'Bobst · Study Room', hour: 14, minute: 0, duration: 90 },
      { title: 'Library Time', kind: 'BUSY', location: '', hour: 15, minute: 0, duration: 60 },
      { title: 'Club Workshop', kind: 'EVENT', location: 'Tisch Hall', hour: 16, minute: 0, duration: 60 },
      { title: 'Math Recitation', kind: 'CLASS', location: 'Warren Weaver Hall', hour: 9, minute: 0, duration: 50 },
      { title: 'Career Event', kind: 'PERSONAL', location: 'Wasserman Center', hour: 12, minute: 0, duration: 60 },
    ];
    const addMock = (friendIndex: number, dayOffset: number, sequence: number, hourDelta: number = 0) => {
      if (!friendQaSelectedIds.includes(-(friendIndex + 1))) return;
      const details = templates[friendIndex];
      const date = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + dayOffset);
      const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), details.hour + hourDelta, details.minute);
      const end = new Date(start.getTime() + details.duration * 60 * 1000);
      friendQaEntries.push({
        userId: -(friendIndex + 1),
        name: VABO_QA_FRIEND_NAMES[friendIndex],
        item: {
          id: -(1000 + friendIndex * 10 + sequence), type: details.kind,
          title: details.title, location: details.location,
          start_at: start.toISOString(), end_at: end.toISOString(), is_all_day: false,
        },
      });
    };
    // Main day: 4 friends -> centered +4 and four visible schedule cards.
    for (let i = 0; i < friendQaCount; i += 1) addMock(i, 0, 0);
    // Neighbor dates demonstrate 1, 3, 4 +N, and empty days.
    addMock(0, -1, 1, 1);
    for (let i = 0; i < Math.min(friendQaCount, 3); i += 1) addMock(i, 1, 2, 2);
    for (let i = 0; i < Math.min(friendQaCount, 4); i += 1) addMock(i, 2, 3, -1);
    if (friendQaCount > 0) addMock(0, 7, 4, 0);
  }
  const displayOverlayItems = friendQaActive ? friendQaEntries : overlayItems;

  const selectedOverlayItems = displayOverlayItems
    .filter(({ item }) => overlapsCalendarDay(
      item,
      new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate()),
      new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + 1),
    ))
    .sort(
      (a, b) =>
        new Date(a.item.start_at).getTime() -
        new Date(b.item.start_at).getTime()
    );

  const selectedPersonalEvents = allPersonalEvents
  .filter((event) => {
    const date = new Date(event.start_at);
    return isSameDay(date, selectedDate);
  })
  .sort(
    (a, b) =>
      new Date(a.start_at).getTime() -
      new Date(b.start_at).getTime()
  );

  function changeMonth(offset: number) {
    const nextMonth = new Date(year, month + offset, 1);
    setVisibleMonth(nextMonth);
    setSelectedDate(nextMonth);
  }

  function selectDay(day: number) {
    setSelectedDate(new Date(year, month, day));
  }


  function openPersonalEventActions(event: PersonalEvent) {
    if (!event.id.startsWith('backend-')) {
      Alert.alert(
        'Local Event',
        'This event was saved before Backend integration. It has not been migrated.'
      );
      return;
    }

    const entryId = Number(event.id.slice('backend-'.length));

    if (!Number.isSafeInteger(entryId) || entryId <= 0) {
      Alert.alert('Error', 'Invalid Backend event ID.');
      return;
    }

    Alert.alert(
      event.title,
      'What would you like to do?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Edit',
          onPress: async () => {
            try {
              const detail = await calendarFriendsApi.getPersonalEntry(entryId);

              setEditingEvent({
                id: event.id,
                title: detail.title,
                start_at: detail.start_at,
                end_at: detail.end_at,
                is_all_day: detail.is_all_day ?? false,
                location: detail.location ?? '',
                notes: detail.description ?? '',
              });
            } catch (error) {
              Alert.alert(
                'Could not open event',
                error instanceof Error
                  ? error.message
                  : 'Failed to load event details.'
              );
            }
          },
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Delete Event?',
              'This event will be permanently deleted.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: async () => {
                    try {
                      await calendarFriendsApi.deletePersonalEntry(entryId);

                      setBackendEvents((current) =>
                        current.filter((item) => item.id !== event.id)
                      );
                    } catch (error) {
                      Alert.alert(
                        'Delete failed',
                        error instanceof Error
                          ? error.message
                          : 'Could not delete the event.'
                      );
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  }

  if (editingEvent) {
    return (
      <AddEventScreen
        key={editingEvent.id}
        selectedDate={new Date(editingEvent.start_at)}
        initialEvent={editingEvent}
        onCancel={() => setEditingEvent(null)}
        onSave={async (updatedEvent) => {
          const entryId = Number(
            editingEvent.id.slice('backend-'.length)
          );

          try {
            const updated = await calendarFriendsApi.updatePersonalEntry(
              entryId,
              {
                title: updatedEvent.title,
                description: updatedEvent.notes,
                location: updatedEvent.location,
                start_at: updatedEvent.start_at,
                end_at: updatedEvent.end_at,
                is_all_day: updatedEvent.is_all_day,
              }
            );

            setBackendEvents((current) =>
              current.map((item) =>
                item.id === editingEvent.id
                  ? {
                      ...updatedEvent,
                      id: editingEvent.id,
                      start_at: updated.start_at,
                      end_at: updated.end_at,
                    }
                  : item
              )
            );

            const nextDate = new Date(updated.start_at);

            setSelectedDate(nextDate);
            setVisibleMonth(
              new Date(nextDate.getFullYear(), nextDate.getMonth(), 1)
            );
            setEditingEvent(null);
          } catch (error) {
            Alert.alert(
              'Update failed',
              error instanceof Error
                ? error.message
                : 'Could not save changes.'
            );
          }
        }}
      />
    );
  }

  if (showAddEvent) {
  return (
    <AddEventScreen
      selectedDate={selectedDate}
      onCancel={() => setShowAddEvent(false)}
      onSave={async (event) => {
        try {
          const created = await calendarFriendsApi.createPersonalEntry({
            title: event.title,
            description: event.notes || null,
            location: event.location || null,
            start_at: event.start_at,
            end_at: event.end_at,
            is_all_day: event.is_all_day,
          });

          setBackendEvents((current) => [
            ...current,
            {
              ...event,
              id: `backend-${created.id}`,
            },
          ]);
          setSelectedDate(new Date(event.start_at));
          setVisibleMonth(
            new Date(
              new Date(event.start_at).getFullYear(),
              new Date(event.start_at).getMonth(),
              1
            )
          );
          setLastSavedEventId(`backend-${created.id}`);
          setShowSavedBanner(true);
          setShowAddEvent(false);
        } catch (error) {
          console.error('Failed to save event:', error);
          Alert.alert('Save failed', 'Could not save your event. Please try again.');
        }
      }}
    />
  );
}

  return (
    <>
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
    >
      <Text style={styles.headerDate}>
        {new Date().toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
      </Text>

      <View style={styles.titleRow}>
  <Text style={styles.title}>Calendar</Text>

  <Pressable
    style={styles.addButton}
    onPress={() => setShowAddEvent(true)}
  >
    <Feather name="plus" size={16} color="#FFFFFF" />
    <Text style={styles.addButtonText}>Add Event</Text>
  </Pressable>
</View>

      <View style={styles.tabs}>
        {(['My Calendar', 'Friends'] as const).map(tab => (
          <Pressable
            key={tab}
            onPress={() => setActiveTab(tab)}
            style={[
              styles.tab,
              activeTab === tab && styles.activeTab,
            ]}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === tab && styles.activeTabText,
              ]}
            >
              {tab}
            </Text>
          </Pressable>
        ))}
      </View>

      {showSavedBanner && activeTab === 'My Calendar' && (
        <View style={styles.savedBanner}>
          <Feather name="check-circle" size={17} color="#171717" />
          <Text style={styles.savedBannerText}>Event saved to My Calendar</Text>
        </View>
      )}

      <View style={styles.monthHeader}>
        <Pressable
          onPress={() => changeMonth(-1)}
          style={styles.arrowButton}
        >
          <Feather name="chevron-left" size={20} color="#444" />
        </Pressable>

        <Text style={styles.monthTitle}>{formatMonth(visibleMonth)}</Text>

        <Pressable
          onPress={() => changeMonth(1)}
          style={styles.arrowButton}
        >
          <Feather name="chevron-right" size={20} color="#444" />
        </Pressable>
      </View>

      <View style={styles.calendarGrid}>
        {WEEKDAYS.map((day, index) => (
          <View key={index} style={styles.dayCell}>
            <Text style={styles.weekday}>{day}</Text>
          </View>
        ))}

        {calendarDays.map((day, index) => {
          if (day === null) {
            return <View key={`empty-${index}`} style={styles.dayCell} />;
          }

          const selected =
            selectedDate.getFullYear() === year &&
            selectedDate.getMonth() === month &&
            selectedDate.getDate() === day;


          // One color per real friend, consistent with their avatar.
          // Count distinct selected friends, not number of events.
          const dayStart = new Date(year, month, day);
          const dayEnd = new Date(year, month, day + 1);
          const friendIdsForDay = friendsForCalendar
            .filter(friend => friendIdsForCalendar.includes(friend.id))
            .filter(friend => displayOverlayItems.some(({ userId, item }) =>
              userId === friend.id && overlapsCalendarDay(item, dayStart, dayEnd)
            ))
            .map(friend => friend.id);
          // VABO_FRIEND_QA_SCHEDULES_V3: both dot count and Shared Schedule derive from SAME entries.
          const displayedFriendIdsForDay = friendIdsForDay;
          const friendCountForDay = activeTab === 'Friends' ? displayedFriendIdsForDay.length : 0;
          const showsFriendCount = activeTab === 'Friends' && friendCountForDay >= 4;
          const persistentRingDay = showsFriendCount;

          return (
            <Pressable
              key={`${year}-${month}-${day}`}
              onPress={() => selectDay(day)}
              style={styles.dayCell}
            >
              <View
                style={[
                  styles.dateCircle,
                  (selected || persistentRingDay) && styles.selectedCircle,
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    (selected || persistentRingDay) && styles.selectedDayText,
                    // VABO_FRIEND_DATE_GEOMETRY_V5: align date + dots to the Figma circle ratios.
                    activeTab === 'Friends' && friendCountForDay >= 1 && friendCountForDay <= 3 && styles.friendDateNumberPosition,
                    showsFriendCount && styles.friendCountCenteredText,
                  ]}
                >
                  {showsFriendCount ? `+${friendCountForDay}` : day}
                </Text>
                {(() => {
                  // For 1–3 friends, show a dot in each friend's avatar color.
                  const myEventsCount = events.filter(event => {
                    const start = getEventDate(event);
                    const end = event.end_at ? new Date(event.end_at) : null;
                    return start !== null && start < dayEnd && (end === null || end > dayStart);
                  }).length + allPersonalEvents.filter(event =>
                    new Date(event.start_at) < dayEnd && new Date(event.end_at) > dayStart
                  ).length;
                  const count = activeTab === 'Friends' ? friendCountForDay : myEventsCount;
                  if (!count) return null;
                  // Friend markers: 1/2/3 distinct friends = 1/2/3 dots.
                  // 4+ friends replace the date label with +N (no dots).
                  if (activeTab === 'Friends') {
                    if (friendCountForDay >= 4) return null;
                    return (
                      <View pointerEvents="none" style={styles.friendDotsRow}>
                        {displayedFriendIdsForDay.map(friendId => {
                          return <View key={friendId} style={[
                            styles.friendDot,
                            // VABO_FRIEND_DATE_GEOMETRY_V5: source screenshot uses light gray (#D2D2D3)
                            // for the small dots inside the selected charcoal circle.
                            // Other dates retain their existing pastel-outline marker palette.
                            { backgroundColor: selected ? '#D2D2D3' : getFriendColors(
                              friendsForCalendar.find(friend => friend.id === friendId)?.name ?? `Friend ${friendId}`
                            ).accent },
                          ]} />;
                        })}
                      </View>
                    );
                  }
                  if (count >= 8) {
                    return <View style={[styles.countRing, styles.selectedCountRing]}>
                      <Text style={styles.countRingText}>+{count}</Text>
                    </View>;
                  }
                  if (count === 1) {
                    return <View style={[styles.eventDot, selected && styles.selectedEventDot]} />;
                  }
                  const colors = ['#C08C78','#9BC9DE','#C5C5CC','#928FC6','#C2A56F','#86B2A2','#DF9EB1'];
                  return <View pointerEvents="none" style={styles.markerRing}>
                    {Array.from({length:count},(_,i) => {
                      const angle = Math.PI / 2
                        + ((count - 1) / 2 - i) * (Math.PI / 9);
                      const radius = 15;
                      return <View key={i} style={{
                        position:'absolute',width:4,height:4,borderRadius:2,
                        left:19 + Math.cos(angle)*radius,
                        top:19 + Math.sin(angle)*radius,
                        backgroundColor: selected ? '#FFFFFF' : '#1C1C1E',
                      }} />;
                    })}
                  </View>;
                })()}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.scheduleSection}>
        <Text style={styles.sectionLabel}>
          {activeTab === 'My Calendar' ? 'YOUR SCHEDULE' : 'PLAN TOGETHER'}
        </Text>

        {activeTab === 'Friends' ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text
              style={[
                styles.selectedDateTitle,
                { flexShrink: 1, marginTop: 10, fontSize: 18 },
              ]}
            >
              Friends’ Schedules
            </Text>

            <Pressable
              onPress={onOpenFriends}
              style={{
                borderWidth: 1,
                borderColor: '#E6E6E9',
                borderRadius: 7,
                paddingHorizontal: 13,
                paddingVertical: 9,
                marginLeft: 10,
              }}
            >
              <Text style={{ fontSize: 12, color: '#242424' }}>
                + Add Friends
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.myScheduleTitleRow}>
            <Text style={[styles.selectedDateTitle, { flexShrink: 1 }]}>
              {formatSelectedDate(selectedDate)}
            </Text>
            <Text style={styles.myScheduleCount}>
              {selectedPersonalEvents.length + selectedEvents.length}{' '}
              {selectedPersonalEvents.length + selectedEvents.length === 1 ? 'event' : 'events'}
            </Text>
          </View>
        )}

        {activeTab === 'Friends' ? (
          <View style={styles.eventList}>
            <Text
              style={{
                fontSize: 12,
                color: '#9B9BA6',
                marginBottom: 20,
              }}
            >
              Choose friends to compare schedules with your own.
            </Text>

            {/* VABO_FRIEND_QA_PASTEL_V2: DEVELOPMENT-ONLY VISUAL COUNT TEST. */}
            {__DEV__ && (
              <View style={styles.friendQaSection}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Toggle Friends Calendar visual QA"
                  style={styles.friendQaToggle}
                  onPress={() => {
                    setFriendQaOpen(value => !value);
                    setFriendQaCount(0);
                    setFriendQaDate(null);
                    setFriendQaSelectedIds([]);
                  }}
                >
                  <Feather name="sliders" size={13} color="#696974" />
                  <Text style={styles.friendQaToggleText}>
                    {friendQaOpen ? 'Hide test preview' : 'Test preview (QA only)'}
                  </Text>
                  <Feather name={friendQaOpen ? 'chevron-up' : 'chevron-down'} size={13} color="#696974" />
                </Pressable>
                {friendQaOpen && (
                  <View style={styles.friendQaPanel}>
                    <Text style={styles.friendQaTitle}>TEST PREVIEW — NOT REAL FRIENDS</Text>
                    <Text style={styles.friendQaHint}>
                      Demo classes and events appear below in Shared Schedule. Select 4 friends for +4;
                      tap pastel-ring avatars to filter. Tiny white dots appear on selected dark days,
                      and colored dots on white days, as in the Figma reference.
                    </Text>
                    <View style={styles.friendQaChips}>
                      {[0, 1, 2, 3, 4, 5, 7, 8, 10].map(number => (
                        <Pressable
                          key={number}
                          accessibilityRole="button"
                          accessibilityLabel={number === 0 ? 'Turn friend test off' : `Test ${number} friends`}
                          onPress={() => {
                            setFriendQaCount(number);
                            setFriendQaDate(number > 0 ? new Date(selectedDate) : null);
                            setFriendQaSelectedIds(Array.from({ length: number }, (_, index) => -(index + 1)));
                          }}
                          style={[styles.friendQaChip, friendQaCount === number && styles.friendQaChipActive]}
                        >
                          <Text style={[styles.friendQaChipText, friendQaCount === number && styles.friendQaChipTextActive]}>
                            {number === 0 ? 'Off' : number}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    {friendQaCount > 0 && friendQaDate !== null && (
                      <>
                        <Text style={styles.friendQaHint}>
                          Demo date: {formatSelectedDate(friendQaDate)}. Tap this day for overlapping class
                          schedules; previous day has 1 friend, next day 3, and day +2 has up to 4.
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Move test to selected date"
                          style={styles.friendQaMoveButton}
                          onPress={() => setFriendQaDate(new Date(selectedDate))}
                        >
                          <Text style={styles.friendQaMoveText}>Move test to selected date</Text>
                        </Pressable>
                        <View style={styles.friendQaExamples}>
                          {Array.from({ length: friendQaCount }, (_, index) => (
                            <View key={index} style={styles.friendQaExampleRow}>
                              <View style={[styles.friendQaAvatar, {
                                backgroundColor: getFriendColors(VABO_QA_FRIEND_NAMES[index]).background,
                              }]}>
                                <Text style={[styles.friendQaAvatarText, {
                                  color: getFriendColors(VABO_QA_FRIEND_NAMES[index]).accent,
                                }]}>F{index + 1}</Text>
                              </View>
                              <Text style={styles.friendQaExampleText}>
                                {VABO_QA_FRIEND_NAMES[index]} · {friendQaSelectedIds.includes(-(index + 1)) ? 'Showing' : 'Hidden'}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </>
                    )}
                    <Text style={styles.friendQaDisclaimer}>
                      TEST ONLY: demo events are not saved or shared. Tap any outlined avatar below to
                      show or hide that friend's events. Off/Hide restores real friends and schedules.
                    </Text>
                  </View>
                )}
              </View>
            )}

            {friendsForCalendar.length === 0 ? (
              <Text style={styles.emptyMessage}>
                No friends added yet.
              </Text>
            ) : (
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 18,
                  marginBottom: 22,
                }}
              >
                {friendsForCalendar.map((friend) => {
                  const selected = friendIdsForCalendar.includes(friend.id);

                  const friendColors = getFriendColors(friend.name);
                  const figmaAvatar = vaboCalendarFriendAvatarColors(friend.name);

                  const firstName = friend.name.trim().split(/\s+/)[0];

                  const duplicateFirstName = friendsForCalendar.some(
                    (other) =>
                      other.id !== friend.id &&
                      other.name.trim().split(/\s+/)[0] === firstName
                  );

                  const displayName = duplicateFirstName
                    ? friend.name.trim().split(/\s+/).slice(-1)[0]
                    : firstName;

                  const initials = friend.name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part.charAt(0))
                    .join('')
                    .toUpperCase();

                  return (
                    <Pressable
                      key={friend.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{checked: selected}}
                      accessibilityLabel={friend.name}
                      onPress={() => {
                        if (friendQaActive) {
                          setFriendQaSelectedIds(previous => previous.includes(friend.id)
                            ? previous.filter(id => id !== friend.id)
                            : [...previous, friend.id]);
                          return;
                        }
                        friendSelectionTouched.current = true;
                        setSelectedFriendIds((previous) =>
                          previous.includes(friend.id)
                            ? previous.filter((id) => id !== friend.id)
                            : previous.length < 10
                              ? [...previous, friend.id]
                              : previous
                        );
                      }}
                      onLongPress={() => friendQaActive
                        ? Alert.alert('Demo Friend', 'This is a local test friend. Tap the avatar to show or hide demo schedules.')
                        : setProfileFriend(friend)}
                      accessibilityHint="Tap to show or hide the calendar; long press for friend management"
                      style={{
                        alignItems: 'center',
                        width: 42, // Reference avatars: 42px diameter, 18px horizontal gap.
                      }}
                    >
                      <View
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 21,
                          borderWidth: selected ? 1 : 0,
                          borderColor: selected ? figmaAvatar.outline : 'transparent',
                          // Selected Maya: #F4FAFC with blue hairline; Leo: #FFF8F5 with peach.
                          // Unselected Priya: gray circle without any colored outline.
                          backgroundColor: selected ? figmaAvatar.fill : '#F1F1F2',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            color: selected ? friendColors.accent : '#A4A4AD',
                          }}
                        >
                          {initials}
                        </Text>
                      </View>

                      <Text
                        numberOfLines={1}
                        style={{
                          marginTop: 7,
                          fontSize: 9,
                          color: '#8F8F98',
                        }}
                      >
                        {displayName}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {friendQaActive && (
              <Text style={styles.friendQaLiveBanner}>
                DEMO SCHEDULE · {friendQaSelectedIds.length} of {friendQaCount} test friends showing
              </Text>
            )}
            {!friendQaActive && overlayLoading ? (
              <ActivityIndicator color="#57068C" />
            ) : !friendQaActive && overlayError ? (
              <Text style={styles.emptyMessage}>{overlayError}</Text>
            ) : friendIdsForCalendar.length === 0 ? (
              <Text style={styles.emptyMessage}>
                Select friends to view shared schedules.
              </Text>
            ) : selectedOverlayItems.length === 0 ? (
              <Text style={styles.emptyMessage}>
                No shared events for this date.
              </Text>
            ) : (
              <>
                <View
                  style={{
                    marginTop: 10,
                    paddingTop: 26,
                    borderTopWidth: 1,
                    borderTopColor: '#EEEEEE',
                  }}
                >
                  <Text style={styles.sectionLabel}>
                    SHARED SCHEDULE
                  </Text>

                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginTop: 12,
                      marginBottom: 22,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 19,
                        fontWeight: '700',
                        color: '#1C1C1E',
                      }}
                    >
                      {formatSelectedDate(selectedDate)}
                    </Text>

                    <Text
                      style={{
                        fontSize: 11,
                        color: '#9999A3',
                      }}
                    >
                      {selectedOverlayItems.length}{' '}
                      {selectedOverlayItems.length === 1
                        ? 'event'
                        : 'events'}
                    </Text>
                  </View>

                  {selectedOverlayItems.map(
                    ({ userId, name, item }, index) => {
                      const isBusy = item.type === 'BUSY';
                      const initials = name
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((part) => part.charAt(0))
                        .join('')
                        .toUpperCase();

                      const timeOptions = {
                        hour: 'numeric' as const,
                        minute: '2-digit' as const,
                      };

                      const timeLabel = item.is_all_day
                        ? 'All day'
                        : `${new Date(item.start_at).toLocaleTimeString(
                            'en-US',
                            timeOptions
                          )}–${new Date(item.end_at).toLocaleTimeString(
                            'en-US',
                            timeOptions
                          )}`;

                      return (
                        <View
                          key={`${userId}-${item.type}-${item.id ?? index}`}
                          style={{
                            borderTopWidth: index === 0 ? 1 : 0,
                            borderBottomWidth: 1,
                            borderColor: '#EEEEEE',
                            paddingTop: 18,
                            paddingBottom: 18,
                          }}
                        >
                          <View
                            style={{
                              borderLeftWidth: 3,
                              borderLeftColor: userId === currentUserId ? '#D3D3D6' : getFriendAccent(friendsForCalendar, userId),
                              paddingLeft: 12,
                            }}
                          >
                            <Text
                              style={{
                                color: '#8F8F98',
                                fontSize: 11,
                                marginBottom: 8,
                              }}
                            >
                              {timeLabel}
                            </Text>

                            <Text
                              style={{
                                color: '#171717',
                                fontSize: 15,
                                fontWeight: '600',
                              }}
                            >
                              {isBusy ? 'Busy' : item.title ?? 'Event'}
                            </Text>

                            {!isBusy && item.location ? (
                              <Text
                                style={{
                                  color: '#9C9CA6',
                                  fontSize: 12,
                                  marginTop: 6,
                                }}
                              >
                                {item.location}
                              </Text>
                            ) : null}

                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                marginTop: 14,
                                gap: 9,
                              }}
                            >
                              <View
                                style={{
                                  width: 22,
                                  height: 22,
                                  borderRadius: 11,
                                  backgroundColor: userId === currentUserId ? '#F1F1F2' : getFriendColors(name).background,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 8,
                                    color: userId === currentUserId ? '#92929D' : getFriendColors(name).accent,
                                  }}
                                >
                                  {initials}
                                </Text>
                              </View>

                              <Text
                                style={{
                                  fontSize: 11,
                                  color: '#9999A3',
                                }}
                              >
                                {name}
                              </Text>
                            </View>
                          </View>
                        </View>
                      );
                    }
                  )}
                </View>

              </>
            )}
          </View>
        ) : (
          <View style={styles.eventList}>
            {selectedPersonalEvents.length > 0 && (
              <>
                <Text style={styles.eventCount}>MY EVENTS</Text>
                {selectedPersonalEvents.map((event, index) => {
                  const added = lastSavedEventId === event.id;
                  const start = new Date(event.start_at);
                  const end = new Date(event.end_at);
                  const timeLabel = event.is_all_day ? 'All day' :
                    `${start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}–${end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
                  return (
                    <Pressable
                      key={event.id}
                      onPress={() => openPersonalEventActions(event)}
                      style={[styles.eventCard, added && styles.justAddedCard]}
                    >
                      {added && <Text style={styles.justAddedLabel}>JUST ADDED</Text>}
                      <Text style={styles.eventCardTime}>{timeLabel}</Text>
                      <View style={styles.eventCardTitleRow}>
                        <Text style={[styles.eventCardTitle, { flex: 1 }]}>{event.title}</Text>
                        {added && <Feather name="chevron-right" size={17} color="#7C7C83" />}
                      </View>
                      <Text style={styles.eventCardLocation}>{event.location || 'No location specified'}</Text>
                      {!added && (
                        <View style={styles.eventAttribution}>
                          <View style={styles.eventMiniAvatar}><Text style={styles.eventMiniInitials}>ME</Text></View>
                          <Text style={styles.eventAttributionText}>My calendar</Text>
                          <Text style={styles.eventAttributionText}>· Personal event</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </>
            )}

            {loading ? (
              <ActivityIndicator color="#57068C" />
            ) : error ? (
              <Text style={styles.emptyMessage}>
                Unable to load NYU events: {error}
              </Text>
            ) : selectedEvents.length > 0 ? (
              <>
                <Text style={styles.eventCount}>NYU EVENTS</Text>
                {selectedEvents.map(event => (
                  <View key={event.id} style={styles.eventCard}>
                    <Text style={styles.eventCardTime}>
                      {formatEventTime(event)}
                    </Text>
                    <Text style={styles.eventCardTitle}>
                      {event.title}
                    </Text>
                    <Text style={styles.eventCardLocation}>
                      {event.location_name || 'Location TBA'}
                    </Text>
                  </View>
                ))}
              </>
            ) : selectedPersonalEvents.length === 0 ? (
              <Text style={styles.emptyMessage}>
                No events scheduled for this date.
              </Text>
            ) : null}
          </View>
        )}
      </View>
    </ScrollView>
    <FriendProfileSheet
      friend={profileFriend}
      calendarVisible={profileFriend !== null && selectedFriendIds.includes(profileFriend.id)}
      onClose={() => setProfileFriend(null)}
      onToggleCalendar={(visible) => {
        if (!profileFriend) return;
        friendSelectionTouched.current = true;
        const friendId = profileFriend.id;
        setSelectedFriendIds(previous => visible
          ? (previous.includes(friendId) || previous.length >= 10 ? previous : [...previous, friendId])
          : previous.filter(id => id !== friendId));
      }}
      onRemoved={(friendId) => {
        setOverlayFriends(previous => previous.filter(friend => friend.id !== friendId));
        setSelectedFriendIds(previous => previous.filter(id => id !== friendId));
      }}
    />
    </>
  );
}

const styles = StyleSheet.create({
  justAddedCard: {
    backgroundColor: '#F5F5F5',
    borderLeftColor: '#E7E7E7',
    borderBottomWidth: 0,
  },
  justAddedLabel: {
    position: 'absolute',
    top: 12,
    right: 10,
    color: '#171717',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0,
    marginBottom: 0,
  },

  titleRow: {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
},
addButton: {
  backgroundColor: '#171717',
  borderRadius: 10,
  paddingHorizontal: 12,
  paddingVertical: 10,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 5,
},
addButtonText: {
  color: '#FFFFFF',
  fontSize: 12,
  fontWeight: '600',
},  
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
  },
  headerDate: {
    color: '#92929D',
    fontSize: 14,
  },
  title: {
    fontSize: 29,
    fontWeight: '700',
    marginTop: 10,
    color: '#171717',
  },
  tabs: {
    flexDirection: 'row',
    marginTop: 38,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
  },
  activeTab: {
    borderBottomWidth: 2,
    borderBottomColor: '#171717',
  },
  tabText: {
    fontSize: 13,
    color: '#999999',
  },
  activeTabText: {
    color: '#171717',
    fontWeight: '600',
  },
  monthHeader: {
    marginTop: 26,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  arrowButton: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderColor: '#EAEAEA',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#171717',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    height: 49,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekday: {
    fontSize: 11,
    color: '#A0A0A8',
  },
  dateCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectedCircle: {
    backgroundColor: '#1C1C1E',
  },
  dayText: {
    fontSize: 13,
    color: '#292929',
  },
  selectedDayText: {
    color: '#FFFFFF',
  },
  scheduleSection: {
    marginTop: 33,
    paddingTop: 26,
    borderTopWidth: 1,
    borderTopColor: '#EEEEEE',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9999A3',
    letterSpacing: 1.4,
  },
  selectedDateTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1C1C1E',
    marginTop: 10,
  },
  myScheduleTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  myScheduleCount: {
    fontSize: 11,
    color: '#9B9BA5',
    marginTop: 10,
  },
  emptyMessage: {
    marginTop: 24,
    color: '#9999A3',
    fontSize: 14,
  },
  savedBanner: {backgroundColor:'#F7F7F8',borderRadius:9,paddingHorizontal:12,paddingVertical:13,flexDirection:'row',alignItems:'center',gap:9,marginTop:12},
  savedBannerText: {fontSize:12,color:'#171717'},
  markerRing: {position:'absolute',width:42,height:42,top:0,left:0},
  countRing: {position:'absolute',width:34,height:34,borderRadius:17,borderWidth:3,borderColor:'#FFFFFF',backgroundColor:'#1C1C1E',alignItems:'center',justifyContent:'center'},
  selectedCountRing: {borderColor:'#FFFFFF'},
  countRingText: {fontSize:10,fontWeight:'700',color:'#FFFFFF'},
  // VABO_FRIEND_COUNT_FONT_V6: reference-size +N label; preserve centered layout.
  friendCountCenteredText: { fontSize: 10, fontWeight: '500', textAlign: 'center', lineHeight: 14, minWidth: 30 },
  // VABO_FRIEND_QA_PASTEL_V2: visually isolated developer-only QA styles.
  friendQaLiveBanner: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5,
    color: '#77717F', marginTop: 12, marginBottom: 12 },
  friendQaSection: { marginBottom: 18 },
  friendQaToggle: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7,
    paddingVertical: 7, paddingHorizontal: 10, borderWidth: 1, borderColor: '#E7E7EA', borderRadius: 7 },
  friendQaToggleText: { color: '#696974', fontSize: 11 },
  friendQaPanel: { marginTop: 10, backgroundColor: '#FAFAFB', borderWidth: 1, borderColor: '#E5E5E9',
    borderRadius: 10, paddingVertical: 13, paddingHorizontal: 12 },
  friendQaTitle: { color: '#575160', fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginBottom: 7 },
  friendQaHint: { color: '#686877', fontSize: 11, lineHeight: 17, marginBottom: 10 },
  friendQaChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 },
  friendQaChip: { minWidth: 37, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1,
    borderColor: '#DADAE0', borderRadius: 7, alignItems: 'center' },
  friendQaChipActive: { backgroundColor: '#1C1C1E', borderColor: '#1C1C1E' },
  friendQaChipText: { fontSize: 12, color: '#34343B' },
  friendQaChipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  friendQaMoveButton: { alignSelf: 'flex-start', borderWidth: 1, borderColor: '#DCDCE1',
    borderRadius: 7, backgroundColor: '#FFFFFF', paddingVertical: 7, paddingHorizontal: 9, marginBottom: 12 },
  friendQaMoveText: { fontSize: 11, color: '#393940' },
  friendQaExamples: { gap: 7, marginBottom: 13 },
  friendQaExampleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  friendQaAvatar: { height: 27, width: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  friendQaAvatarText: { fontSize: 9, fontWeight: '700' },
  friendQaExampleText: { color: '#646470', fontSize: 11, flexShrink: 1 },
  friendQaDisclaimer: { color: '#9999A5', fontSize: 10, lineHeight: 15 },
  // VABO_FRIEND_DATE_GEOMETRY_V5: precise positions measured from the reference.
  // The date numeral is centered around 40% of the circle's height.
  // Only apply to Friends days with 1–3 dot markers; +N stays centered.
  friendDateNumberPosition: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    textAlign: 'center',
    lineHeight: 18,
    fontSize: 11.5,
    fontWeight: '400',
  },
  // Dot center y=30.5/42 (72.6%); 4.75px center spacing matches Figma.
  friendDotsRow: {
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1.75,
  },
  friendDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  eventDot: {
  width: 4,
  height: 4,
  borderRadius: 2,
  backgroundColor: '#1C1C1E',
  position: 'absolute',
  bottom: 5,
},
selectedEventDot: {
  backgroundColor: '#FFFFFF',
},
eventList: {
  marginTop: 20,
},
eventCount: {
  fontSize: 12,
  color: '#9999A3',
  marginBottom: 12,
},
eventCard: {
  paddingVertical: 15,
  paddingHorizontal: 12,
  borderLeftWidth: 3,
  borderLeftColor: '#EAEAEA',
  borderBottomWidth: 1,
  borderBottomColor: '#EEEEEE',
  marginBottom: 10,
  minHeight: 78,
},
eventCardTitleRow: {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
},
eventAttribution: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 6,
  marginTop: 10,
},
eventMiniAvatar: {
  width: 19,
  height: 19,
  borderRadius: 10,
  backgroundColor: '#F0F0F2',
  alignItems: 'center',
  justifyContent: 'center',
},
eventMiniInitials: {
  fontSize: 9,
  fontWeight: '600',
  color: '#8F8F98',
},
eventAttributionText: {
  fontSize: 10,
  color: '#A0A0A8',
},
eventCardTime: {
  fontSize: 12,
  color: '#8F8F98',
  marginBottom: 8,
},
eventCardTitle: {
  fontSize: 15,
  fontWeight: '600',
  color: '#171717',
},
eventCardLocation: {
  fontSize: 12,
  color: '#9C9CA6',
  marginTop: 6,
},
});