import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import { showAlert } from '@/lib/alerts';
import { useAuth } from '@/providers/AuthProvider';
import { signOut } from '@/services/auth/auth.service';
import {
  getUserProfile,
  updateProfileDetails,
  type UserProfile,
} from '@/services/profile/profile.service';
import {
  GENDER_OPTIONS,
  buildProfileDetails,
  convertHeightInputs,
  convertWeightInput,
  type ProfileFormState,
  type ProfileGender,
} from '@/services/profile/profile.validation';
import {
  DashboardBorders,
  DashboardLayout,
  DashboardRadii,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

function toFormState(profile: UserProfile): ProfileFormState {
  const gender = GENDER_OPTIONS.includes(profile.gender as ProfileGender)
    ? (profile.gender as ProfileGender)
    : null;

  return {
    preferredName: profile.preferred_name,
    age: String(profile.age),
    gender,
    height: profile.height_cm === null ? '' : String(profile.height_cm),
    heightInches: '',
    heightUnit: 'cm',
    weight: String(profile.weight_kg),
    weightUnit: 'kg',
  };
}

export default function ProfileScreen() {
  const { user, loading: authLoading } = useAuth();
  const { dashboard, spacing } = useTheme();
  const insets = useSafeAreaInsets();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState<ProfileFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (authLoading || !user?.id) return;

    let active = true;
    const userId = user.id;

    getUserProfile(userId)
      .then((loadedProfile) => {
        if (!active) return;
        setProfile(loadedProfile);
        setLoadError(null);
        setLoadedUserId(userId);
      })
      .catch(() => {
        if (!active) return;
        setProfile(null);
        setLoadError('Unable to load your profile. Please try again.');
        setLoadedUserId(userId);
      });

    return () => {
      active = false;
    };
  }, [authLoading, reloadKey, user?.id]);

  function handleRetry() {
    setLoadError(null);
    setLoadedUserId(null);
    setReloadKey((current) => current + 1);
  }

  function startEditing() {
    if (!profile) return;

    setForm(toFormState(profile));
    setFormError(null);
    setSaveError(null);
    setSaveSuccess(null);
    setIsEditing(true);
  }

  function cancelEditing() {
    if (profile) {
      setForm(toFormState(profile));
    }
    setFormError(null);
    setSaveError(null);
    setIsEditing(false);
  }

  function updateForm(patch: Partial<ProfileFormState>) {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setFormError(null);
    setSaveError(null);
  }

  function handleHeightUnitChange(nextUnit: ProfileFormState['heightUnit']) {
    if (!form || form.heightUnit === nextUnit) return;

    const converted = convertHeightInputs(
      form.height,
      form.heightInches,
      form.heightUnit,
      nextUnit,
    );

    updateForm({
      heightUnit: nextUnit,
      height: converted.height,
      heightInches: converted.inches,
    });
  }

  function handleWeightUnitChange(nextUnit: ProfileFormState['weightUnit']) {
    if (!form || form.weightUnit === nextUnit) return;

    updateForm({
      weightUnit: nextUnit,
      weight: convertWeightInput(form.weight, form.weightUnit, nextUnit),
    });
  }

  async function handleSave() {
    if (!form || isSaving) return;

    const validated = buildProfileDetails(form);

    if (!validated.ok) {
      setFormError(validated.error);
      setSaveError(null);
      return;
    }

    if (!user) {
      setSaveError('Your session has expired. Please sign in again.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    setSaveError(null);

    try {
      const savedProfile = await updateProfileDetails(user.id, validated.data);
      setProfile(savedProfile);
      setForm(toFormState(savedProfile));
      setIsEditing(false);
      setSaveSuccess('Profile updated.');
    } catch {
      setSaveError('We could not save your profile. Please try again.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);

    try {
      const { error } = await signOut();

      if (error) {
        showAlert('Sign out failed', error.message);
      }
    } catch {
      showAlert('Error', 'Something went wrong while signing out.');
    } finally {
      setSigningOut(false);
    }
  }

  const isLoading =
    authLoading || (Boolean(user?.id) && loadedUserId !== user?.id);
  const inputStyle = {
    backgroundColor: dashboard.secondaryBackground,
    color: dashboard.text,
    borderColor: dashboard.divider,
    borderRadius: DashboardRadii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  };

  return (
    <View style={[styles.screen, { backgroundColor: dashboard.background }]}>
      <KeyboardAwareScrollView
        style={[styles.screen, { backgroundColor: dashboard.background }]}
        contentContainerStyle={{
          paddingTop: insets.top + spacing.lg,
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing['4xl'] + insets.bottom,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: spacing.xl }}>
          <View style={{ gap: spacing.xs }}>
            <Text
              style={[
                DashboardTypography.eyebrow,
                { color: dashboard.primaryAccent },
              ]}
            >
              ACCOUNT
            </Text>
            <Text
              style={[DashboardTypography.section, { color: dashboard.text }]}
            >
              Profile
            </Text>
          </View>

          <SectionCard>
            <Text
              style={[
                DashboardTypography.caption,
                { color: dashboard.textMuted },
              ]}
            >
              Signed in as
            </Text>
            <Text
              style={[
                DashboardTypography.bodyStrong,
                { color: dashboard.text, marginTop: spacing.xs },
              ]}
            >
              {user?.email ?? 'No email available'}
            </Text>
          </SectionCard>

          {isLoading ? (
            <SectionCard>
              <View
                style={{
                  alignItems: 'center',
                  gap: spacing.md,
                  paddingVertical: spacing.lg,
                }}
              >
                <ActivityIndicator color={dashboard.primaryAccent} />
                <Text
                  style={[
                    DashboardTypography.supporting,
                    { color: dashboard.textSecondary, textAlign: 'center' },
                  ]}
                >
                  Loading your profile...
                </Text>
              </View>
            </SectionCard>
          ) : !user ? (
            <SectionCard>
              <Text
                style={[
                  DashboardTypography.supporting,
                  { color: dashboard.textSecondary, textAlign: 'center' },
                ]}
              >
                Please sign in to view your profile.
              </Text>
            </SectionCard>
          ) : !profile ? (
            <SectionCard>
              <Text
                style={[
                  DashboardTypography.bodyStrong,
                  {
                    color: loadError ? dashboard.error : dashboard.textSecondary,
                    textAlign: 'center',
                  },
                ]}
              >
                {loadError ?? "We couldn't find your profile."}
              </Text>
              <View style={{ marginTop: spacing.lg }}>
                <DashboardButton
                  title="Try Again"
                  variant="secondary"
                  onPress={handleRetry}
                />
              </View>
            </SectionCard>
          ) : isEditing && form ? (
            <SectionCard>
              <SectionHeading title="Edit profile" />

              <View style={{ gap: spacing.lg, marginTop: spacing.lg }}>
                <View style={{ gap: spacing.xs }}>
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    Preferred name
                  </Text>
                  <TextInput
                    value={form.preferredName}
                    onChangeText={(preferredName) =>
                      updateForm({ preferredName })
                    }
                    accessibilityLabel="Preferred name"
                    placeholder="Preferred name"
                    placeholderTextColor={dashboard.textMuted}
                    style={[styles.input, DashboardTypography.body, inputStyle]}
                  />
                </View>

                <View style={{ gap: spacing.xs }}>
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    Age
                  </Text>
                  <TextInput
                    value={form.age}
                    onChangeText={(age) => updateForm({ age })}
                    accessibilityLabel="Age"
                    placeholder="Your age"
                    placeholderTextColor={dashboard.textMuted}
                    keyboardType="number-pad"
                    style={[styles.input, DashboardTypography.body, inputStyle]}
                  />
                </View>

                <View style={{ gap: spacing.xs }}>
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    Gender
                  </Text>
                  <View style={[styles.optionsRow, { gap: spacing.sm }]}>
                    {GENDER_OPTIONS.map((option) => {
                      const selected = form.gender === option;
                      return (
                        <Pressable
                          key={option}
                          onPress={() =>
                            updateForm({
                              gender: selected ? null : option,
                            })
                          }
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={[
                            styles.optionButton,
                            {
                              backgroundColor: selected
                                ? dashboard.elevated
                                : dashboard.secondaryBackground,
                              borderColor: selected
                                ? dashboard.primaryAccent
                                : dashboard.divider,
                              borderRadius: DashboardRadii.badge,
                              paddingHorizontal: spacing.md,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              DashboardTypography.action,
                              {
                                color: selected
                                  ? dashboard.primaryAccent
                                  : dashboard.textSecondary,
                              },
                            ]}
                          >
                            {option}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: spacing.xs }}>
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    Height
                  </Text>
                  <View style={[styles.row, { gap: spacing.sm }]}>
                    <TextInput
                      value={form.height}
                      onChangeText={(height) => updateForm({ height })}
                      accessibilityLabel="Height"
                      placeholder={
                        form.heightUnit === 'cm' ? 'Height in cm' : 'Feet'
                      }
                      placeholderTextColor={dashboard.textMuted}
                      keyboardType="decimal-pad"
                      style={[
                        styles.input,
                        styles.flexInput,
                        DashboardTypography.body,
                        inputStyle,
                      ]}
                    />
                    {form.heightUnit === 'ft' ? (
                      <TextInput
                        value={form.heightInches}
                        onChangeText={(heightInches) =>
                          updateForm({ heightInches })
                        }
                        accessibilityLabel="Height inches"
                        placeholder="Inches"
                        placeholderTextColor={dashboard.textMuted}
                        keyboardType="decimal-pad"
                        style={[
                          styles.input,
                          styles.flexInput,
                          DashboardTypography.body,
                          inputStyle,
                        ]}
                      />
                    ) : null}
                  </View>
                  <View style={[styles.optionsRow, { gap: spacing.sm }]}>
                    {(['cm', 'ft'] as const).map((unit) => {
                      const selected = form.heightUnit === unit;
                      return (
                        <Pressable
                          key={unit}
                          onPress={() => handleHeightUnitChange(unit)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            unit === 'cm'
                              ? 'Use centimetres'
                              : 'Use feet and inches'
                          }
                          accessibilityState={{ selected }}
                          style={[
                            styles.optionButton,
                            {
                              backgroundColor: selected
                                ? dashboard.elevated
                                : dashboard.secondaryBackground,
                              borderColor: selected
                                ? dashboard.primaryAccent
                                : dashboard.divider,
                              borderRadius: DashboardRadii.badge,
                              paddingHorizontal: spacing.md,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              DashboardTypography.action,
                              {
                                color: selected
                                  ? dashboard.primaryAccent
                                  : dashboard.textSecondary,
                              },
                            ]}
                          >
                            {unit}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: spacing.xs }}>
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    Weight
                  </Text>
                  <TextInput
                    value={form.weight}
                    onChangeText={(weight) => updateForm({ weight })}
                    accessibilityLabel="Weight"
                    placeholder={`Weight in ${form.weightUnit}`}
                    placeholderTextColor={dashboard.textMuted}
                    keyboardType="decimal-pad"
                    style={[styles.input, DashboardTypography.body, inputStyle]}
                  />
                  <View style={[styles.optionsRow, { gap: spacing.sm }]}>
                    {(['kg', 'lb'] as const).map((unit) => {
                      const selected = form.weightUnit === unit;
                      return (
                        <Pressable
                          key={unit}
                          onPress={() => handleWeightUnitChange(unit)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            unit === 'kg' ? 'Use kilograms' : 'Use pounds'
                          }
                          accessibilityState={{ selected }}
                          style={[
                            styles.optionButton,
                            {
                              backgroundColor: selected
                                ? dashboard.elevated
                                : dashboard.secondaryBackground,
                              borderColor: selected
                                ? dashboard.primaryAccent
                                : dashboard.divider,
                              borderRadius: DashboardRadii.badge,
                              paddingHorizontal: spacing.md,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              DashboardTypography.action,
                              {
                                color: selected
                                  ? dashboard.primaryAccent
                                  : dashboard.textSecondary,
                              },
                            ]}
                          >
                            {unit}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {formError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.error },
                    ]}
                  >
                    {formError}
                  </Text>
                ) : null}
                {saveError ? (
                  <Text
                    accessibilityRole="alert"
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.error },
                    ]}
                  >
                    {saveError}
                  </Text>
                ) : null}

                <View style={{ gap: spacing.md }}>
                  <DashboardButton
                    title="Save Changes"
                    onPress={handleSave}
                    loading={isSaving}
                    disabled={isSaving}
                  />
                  <DashboardButton
                    title="Cancel"
                    variant="secondary"
                    onPress={cancelEditing}
                    disabled={isSaving}
                  />
                </View>
              </View>
            </SectionCard>
          ) : (
            <>
              {saveSuccess ? (
                <Text
                  accessibilityRole="alert"
                  style={[
                    DashboardTypography.bodyStrong,
                    { color: dashboard.success, textAlign: 'center' },
                  ]}
                >
                  {saveSuccess}
                </Text>
              ) : null}

              <SectionCard>
                <SectionHeading title="Personal details" />
                <View style={{ marginTop: spacing.md }}>
                  {[
                    ['Preferred name', profile.preferred_name],
                    ['Age', String(profile.age)],
                    ['Gender', profile.gender ?? 'Not set'],
                    [
                      'Height',
                      profile.height_cm === null
                        ? 'Not set'
                        : `${profile.height_cm} cm`,
                    ],
                    ['Weight', `${profile.weight_kg} kg`],
                  ].map(([label, value], index, rows) => (
                    <View
                      key={label}
                      style={[
                        styles.detailRow,
                        {
                          gap: spacing.md,
                          paddingVertical: spacing.md,
                          borderBottomWidth:
                            index < rows.length - 1
                              ? DashboardBorders.hairline
                              : 0,
                          borderBottomColor: dashboard.divider,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          DashboardTypography.supporting,
                          { color: dashboard.textMuted },
                        ]}
                      >
                        {label}
                      </Text>
                      <Text
                        style={[
                          styles.detailValue,
                          DashboardTypography.bodyStrong,
                          {
                            color:
                              value === 'Not set'
                                ? dashboard.textSecondary
                                : dashboard.text,
                          },
                        ]}
                      >
                        {value}
                      </Text>
                    </View>
                  ))}
                </View>
              </SectionCard>

              <DashboardButton title="Edit Profile" onPress={startEditing} />
            </>
          )}

          <DashboardButton
            title="Sign Out"
            variant="secondary"
            onPress={handleSignOut}
            loading={signingOut}
            disabled={signingOut || isSaving}
          />
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  detailValue: {
    flex: 1,
    textAlign: 'right',
  },
  input: {
    borderWidth: DashboardBorders.hairline,
    minHeight: DashboardLayout.minTouchTarget,
  },
  flexInput: {
    flex: 1,
  },
  row: {
    flexDirection: 'row',
  },
  optionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  optionButton: {
    borderWidth: DashboardBorders.hairline,
    minHeight: DashboardLayout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
