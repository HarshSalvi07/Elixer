import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-aware-scroll-view";
import { useRouter } from "expo-router";
import { signInWithEmail } from "@/services/auth/auth.service";
import { useTheme } from "@/theme/ThemeProvider";

export default function LoginScreen() {
  const router = useRouter();
  const { colors, radius, typography } = useTheme();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin() {
    setError("");

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    setLoading(true);

    try {
      const { error } = await signInWithEmail(email.trim(), password);

      if (error) {
        setError(error.message);
        return;
      }
<<<<<<< HEAD
=======
      router.replace("/");
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollView
        enableOnAndroid
        extraScrollHeight={30}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.heading}>
          <Text
            style={[
              styles.title,
              {
                color: colors.text,
                fontSize: typography.fontSize["3xl"],
                lineHeight: typography.lineHeight["3xl"],
                fontWeight: typography.fontWeight.bold,
              },
            ]}
          >
            Welcome to Elixer
          </Text>

          <Text
            style={[
              styles.subtitle,
              {
                color: colors.textMuted,
                fontSize: typography.fontSize.md,
                lineHeight: typography.lineHeight.md,
              },
            ]}
          >
            Sign in and continue your journey of personal growth.
          </Text>
        </View>

        <View style={styles.form}>
          {/* Email */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>Email</Text>

            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Enter your email"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="emailAddress"
              returnKeyType="next"
              style={[
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: radius.md,
                },
              ]}
            />
          </View>

          {/* Password */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>Password</Text>

            <View
              style={[
                styles.passwordContainer,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: radius.md,
                },
              ]}
            >
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPassword}
                textContentType="password"
                autoCapitalize="none"
                style={[styles.passwordInput, { color: colors.text }]}
              />

              <Pressable
                onPress={() => setShowPassword((previous) => !previous)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={
                  showPassword ? "Hide password" : "Show password"
                }
              >
                <Text style={[styles.toggleText, { color: colors.primary }]}>
                  {showPassword ? "Hide" : "Show"}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Error */}
          {error ? (
            <Text style={[styles.error, { color: colors.error }]}>{error}</Text>
          ) : null}

          {/* Sign in */}
          <Pressable
            onPress={handleLogin}
            disabled={loading}
            style={({ pressed }) => [
              styles.button,
              {
                backgroundColor: colors.primary,
                borderRadius: radius.md,
                opacity: pressed || loading ? 0.7 : 1,
              },
            ]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.buttonText}>Sign In</Text>
            )}
          </Pressable>

          {/* Signup link */}
          <Pressable
            onPress={() => router.push("/(auth)/signup")}
            style={styles.linkButton}
          >
            <Text style={[styles.linkText, { color: colors.primary }]}>
<<<<<<< HEAD
              {"Don't have an account? Sign up"}
=======
              Don&apos;t have an account? Sign up
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
            </Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  heading: {
    marginBottom: 32,
  },
  title: {
    fontWeight: "700",
    marginBottom: 12,
  },
  subtitle: {
    lineHeight: 22,
  },
  form: {
    gap: 20,
  },
  field: {
    gap: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: "600",
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
  },
  passwordContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 16,
  },
  toggleText: {
    fontSize: 14,
    fontWeight: "600",
    paddingLeft: 12,
  },
  error: {
    fontSize: 14,
  },
  button: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  linkButton: {
    alignItems: "center",
    paddingVertical: 8,
  },
  linkText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
