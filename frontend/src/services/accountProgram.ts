import AsyncStorage from '@react-native-async-storage/async-storage';

// Program is not in /users/me. Store only on this device, scoped by authenticated user ID.
const key = (userId: number) => `vabo/program/${userId}/v1`;
export async function getAccountProgram(userId: number): Promise<string | null> {
  const value = await AsyncStorage.getItem(key(userId));
  return value && value.trim() ? value : null;
}
export async function saveAccountProgram(userId: number, program: string): Promise<void> {
  await AsyncStorage.setItem(key(userId), program.trim());
}
