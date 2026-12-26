import "react-native-url-polyfill/auto";

import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase environment variables.");
}

<<<<<<< HEAD
const webStorage =
  Platform.OS === "web" && typeof localStorage !== "undefined"
    ? localStorage
    : null;

const storage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === "web") {
      return webStorage ? webStorage.getItem(key) : null;
=======
export const supabaseStorage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem(key);
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
    }

    return SecureStore.getItemAsync(key);
  },

  setItem: async (key: string, value: string): Promise<void> => {
<<<<<<< HEAD
    if (Platform.OS === "web") {
      webStorage?.setItem(key, value);
=======
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
      return;
    }

    await SecureStore.setItemAsync(key, value);
  },

  removeItem: async (key: string): Promise<void> => {
<<<<<<< HEAD
    if (Platform.OS === "web") {
      webStorage?.removeItem(key);
=======
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
      return;
    }

    await SecureStore.deleteItemAsync(key);
  },
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: supabaseStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === "web",
  },
});
