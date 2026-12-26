import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { showAlert } from "@/lib/alerts";
import { useAuth } from "@/providers/AuthProvider";
import { useTheme } from "@/theme/ThemeProvider";

import {
  addUserPOISelection,
  getActivePOICatalogue,
  getUserPOISelections,
  updateUserPOISelection,
} from "@/services/poi/poi.service";

import type {
  PoiCatalogueItem,
  UserPoiPriority,
  UserPoiSelection,
  UserPoiSelectionWithCatalogue,
} from "@/services/poi/poi.types";

async function fetchPOIData(
  userId: string,
): Promise<[PoiCatalogueItem[], UserPoiSelectionWithCatalogue[]]> {
  return Promise.all([
    getActivePOICatalogue(),
    getUserPOISelections(userId),
  ]);
}

export default function PoisScreen() {
  const { user, loading: authLoading } = useAuth();
  const { colors, radius, spacing, typography } = useTheme();

  const userId = user?.id;

  const [catalogue, setCatalogue] = useState<PoiCatalogueItem[]>([]);
  const [userPOIs, setUserPOIs] = useState<UserPoiSelection[]>([]);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [screenLoading, setScreenLoading] = useState(false);
  const [addingPOIId, setAddingPOIId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // POI editing state
  const [editingPOIId, setEditingPOIId] = useState<string | null>(null);
  const [baselineDraft, setBaselineDraft] = useState("");
  const [targetDraft, setTargetDraft] = useState("");
  const [priorityDraft, setPriorityDraft] = useState<UserPoiPriority>("medium");
  const [savingPOI, setSavingPOI] = useState(false);

  useEffect(() => {
    if (authLoading || !userId) {
      return;
    }

    let cancelled = false;

    void fetchPOIData(userId)
      .then(([catalogueData, userPOIData]) => {
        if (cancelled) {
          return;
        }

        setCatalogue(catalogueData);
        setUserPOIs(
          [...userPOIData].sort((a, b) =>
            b.created_at.localeCompare(a.created_at),
          ),
        );
        setErrorMessage(null);
        setLoadedUserId(userId);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }

        console.error("POI loading error:", error);
        setErrorMessage("Unable to load your POIs. Please try again.");
        setLoadedUserId(userId);
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, userId]);

  async function handleRetryLoad() {
    if (!userId) {
      return;
    }

    setScreenLoading(true);
    setErrorMessage(null);

    try {
      const [catalogueData, userPOIData] = await fetchPOIData(userId);

      setCatalogue(catalogueData);
      setUserPOIs(
        [...userPOIData].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        ),
      );
      setErrorMessage(null);
      setLoadedUserId(userId);
    } catch (error) {
      console.error("POI loading error:", error);
      setErrorMessage("Unable to load your POIs. Please try again.");
      setLoadedUserId(userId);
    } finally {
      setScreenLoading(false);
    }
  }

  async function handleAddPOI(poiId: string) {
    if (!user?.id || addingPOIId) {
      return;
    }

    setAddingPOIId(poiId);

    try {
      const newUserPOI = await addUserPOISelection(user.id, poiId);
      setUserPOIs((current) => [...current, newUserPOI]);
    } catch (error) {
      console.error("POI addition error:", error);

      showAlert(
        "Unable to add POI",
        "Something went wrong. Please try again.",
      );
    } finally {
      setAddingPOIId(null);
    }
  }

  function handleEditPOI(userPOI: UserPoiSelection) {
    setEditingPOIId(userPOI.id);
    setBaselineDraft(userPOI.baseline ?? "");
    setTargetDraft(userPOI.target ?? "");
    setPriorityDraft(userPOI.priority);
  }

  async function handleSavePOI(selection: UserPoiSelection) {
    if (!user?.id || savingPOI) {
      return;
    }

    setSavingPOI(true);

    try {
      const updatedPOI = await updateUserPOISelection(
        user.id,
        selection.poi_id,
        {
          baseline: baselineDraft.trim() || null,
          target: targetDraft.trim() || null,
          priority: priorityDraft,
        },
      );

      setUserPOIs((current) =>
        current.map((poi) =>
          poi.id === selection.id ? { ...poi, ...updatedPOI } : poi,
        ),
      );

      setEditingPOIId(null);

      showAlert("Success", "Your POI has been updated.");
    } catch (error) {
      console.error("POI update error:", error);

      showAlert(
        "Update failed",
        "Unable to update your POI. Please try again.",
      );
    } finally {
      setSavingPOI(false);
    }
  }

  const selectedPOICount = userPOIs.length;
  const isScreenLoading =
    authLoading ||
    screenLoading ||
    (Boolean(userId) && loadedUserId !== userId);

  if (isScreenLoading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.textSecondary, marginTop: 12 }}>
          Loading your POIs...
        </Text>
      </View>
    );
  }

  if (!user) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.text }}>
          Please sign in to manage your POIs.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.container, { padding: spacing.lg }]}
    >
      <Text
        style={[
          styles.title,
          {
            color: colors.text,
            fontSize: typography.fontSize["3xl"],
            lineHeight: typography.lineHeight["3xl"],
          },
        ]}
      >
        My POIs
      </Text>

      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        Explore and manage your personal areas of improvement.
      </Text>

      {/* Selected POIs */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Your Selected POIs ({selectedPOICount})
        </Text>

        {userPOIs.length === 0 ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.lg,
              },
            ]}
          >
            <Text style={{ color: colors.textSecondary }}>
              {"You haven't selected any POIs yet."}
            </Text>
          </View>
        ) : (
          userPOIs.map((userPOI) => {
            const poi = catalogue.find((item) => item.id === userPOI.poi_id);

            const isEditing = editingPOIId === userPOI.id;

            return (
              <View
                key={userPOI.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radius.lg,
                  },
                ]}
              >
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {poi?.name ?? "Selected POI"}
                </Text>

                {isEditing ? (
                  <>
                    <Text style={[styles.fieldLabel, { color: colors.text }]}>
                      Baseline
                    </Text>

                    <TextInput
                      value={baselineDraft}
                      onChangeText={setBaselineDraft}
                      placeholder="Enter your current level"
                      placeholderTextColor={colors.textMuted}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceSecondary,
                          borderRadius: radius.md,
                        },
                      ]}
                    />

                    <Text style={[styles.fieldLabel, { color: colors.text }]}>
                      Target
                    </Text>

                    <TextInput
                      value={targetDraft}
                      onChangeText={setTargetDraft}
                      placeholder="Enter your target"
                      placeholderTextColor={colors.textMuted}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceSecondary,
                          borderRadius: radius.md,
                        },
                      ]}
                    />

                    <Text style={[styles.fieldLabel, { color: colors.text }]}>
                      Priority
                    </Text>

                    <View style={styles.priorityRow}>
                      {(["low", "medium", "high"] as const).map((priority) => {
                        const isSelected = priorityDraft === priority;

                        return (
                          <Pressable
                            key={priority}
                            onPress={() => setPriorityDraft(priority)}
                            style={[
                              styles.priorityButton,
                              {
                                backgroundColor: isSelected
                                  ? colors.primary
                                  : colors.surfaceSecondary,
                                borderColor: colors.border,
                                borderRadius: radius.md,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                color: isSelected
                                  ? colors.textOnPrimary
                                  : colors.text,
                                fontWeight: "600",
                              }}
                            >
                              {priority.charAt(0).toUpperCase() +
                                priority.slice(1)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Pressable
                      onPress={() => void handleSavePOI(userPOI)}
                      disabled={savingPOI}
                      style={[
                        styles.button,
                        {
                          backgroundColor: colors.primary,
                          borderRadius: radius.md,
                          opacity: savingPOI ? 0.6 : 1,
                        },
                      ]}
                    >
                      {savingPOI ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={styles.buttonText}>Save Changes</Text>
                      )}
                    </Pressable>

                    <Pressable
                      onPress={() => setEditingPOIId(null)}
                      disabled={savingPOI}
                      style={[
                        styles.button,
                        {
                          backgroundColor: colors.surfaceSecondary,
                          borderRadius: radius.md,
                        },
                      ]}
                    >
                      <Text style={[styles.buttonText, { color: colors.text }]}>
                        Cancel
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Text style={{ color: colors.textSecondary }}>
                      Baseline: {userPOI.baseline ?? "Not set"}
                    </Text>

                    <Text style={{ color: colors.textSecondary }}>
                      Target: {userPOI.target ?? "Not set"}
                    </Text>

                    <Text style={{ color: colors.textSecondary }}>
                      Status: {userPOI.status}
                    </Text>

                    <Text style={{ color: colors.textSecondary }}>
                      Priority: {userPOI.priority}
                    </Text>

                    <Pressable
                      onPress={() => handleEditPOI(userPOI)}
                      style={[
                        styles.button,
                        {
                          backgroundColor: colors.primary,
                          borderRadius: radius.md,
                        },
                      ]}
                    >
                      <Text style={styles.buttonText}>Edit POI</Text>
                    </Pressable>
                  </>
                )}
              </View>
            );
          })
        )}
      </View>

      {/* Available POIs */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Explore POIs
        </Text>

        {errorMessage ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.lg,
              },
            ]}
          >
            <Text style={{ color: colors.error }}>{errorMessage}</Text>

            <Pressable
              onPress={() => void handleRetryLoad()}
              style={[
                styles.button,
                {
                  backgroundColor: colors.primary,
                  borderRadius: radius.md,
                  marginTop: 12,
                },
              ]}
            >
              <Text style={styles.buttonText}>Try Again</Text>
            </Pressable>
          </View>
        ) : catalogue.length === 0 ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.lg,
              },
            ]}
          >
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              No POIs available yet
            </Text>

            <Text style={{ color: colors.textSecondary }}>
              New areas of improvement will appear here once they are added to
              the official Elixer catalogue.
            </Text>
          </View>
        ) : (
          catalogue.map((poi) => {
            const isAdded = userPOIs.some((item) => item.poi_id === poi.id);

            const isAdding = addingPOIId === poi.id;

            return (
              <View
                key={poi.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radius.lg,
                  },
                ]}
              >
                <Text style={[styles.category, { color: colors.primary }]}>
                  {poi.category}
                </Text>

                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {poi.name}
                </Text>

                <Text style={{ color: colors.textSecondary }}>
                  {poi.description}
                </Text>

                <Pressable
                  onPress={() => void handleAddPOI(poi.id)}
                  disabled={isAdded || addingPOIId !== null}
                  style={({ pressed }) => [
                    styles.button,
                    {
                      backgroundColor: isAdded
                        ? colors.surfaceSecondary
                        : colors.primary,
                      borderRadius: radius.md,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  {isAdding ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text
                      style={[
                        styles.buttonText,
                        isAdded && { color: colors.textSecondary },
                      ]}
                    >
                      {isAdded ? "Added" : "Add to My POIs"}
                    </Text>
                  )}
                </Pressable>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  title: {
    fontWeight: "700",
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 23,
    marginBottom: 28,
  },
  section: {
    marginBottom: 28,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: "700",
    marginBottom: 4,
  },
  card: {
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  category: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: "700",
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: "600",
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  priorityRow: {
    flexDirection: "row",
    gap: 8,
  },
  priorityButton: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    paddingHorizontal: 8,
  },
  button: {
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
});
