import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createClientMock } = vi.hoisted(() => ({
  createClientMock: vi.fn(() => ({})),
}));

vi.mock('react-native-url-polyfill/auto', () => ({}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: createClientMock,
}));

describe('supabase web storage', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
    createClientMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('does not throw during server rendering when localStorage is unavailable', async () => {
    vi.stubGlobal('localStorage', undefined);

    const { supabaseStorage } = await import('@/lib/supabase/client');

    await expect(supabaseStorage.getItem('session')).resolves.toBeNull();
    await expect(supabaseStorage.setItem('session', 'value')).resolves.toBeUndefined();
    await expect(supabaseStorage.removeItem('session')).resolves.toBeUndefined();
    expect(createClientMock).toHaveBeenCalled();
  });

  it('uses browser localStorage when it is available', async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => {
        values.set(key, value);
      }),
      removeItem: vi.fn((key: string) => {
        values.delete(key);
      }),
    };
    vi.stubGlobal('localStorage', storage);

    const { supabaseStorage } = await import('@/lib/supabase/client');

    await supabaseStorage.setItem('session', 'value');
    await expect(supabaseStorage.getItem('session')).resolves.toBe('value');
    await supabaseStorage.removeItem('session');
    await expect(supabaseStorage.getItem('session')).resolves.toBeNull();

    expect(storage.setItem).toHaveBeenCalledWith('session', 'value');
    expect(storage.removeItem).toHaveBeenCalledWith('session');
  });
});
