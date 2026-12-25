/// <reference types="jest" />

import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import ProfileScreen from "../app/(tabs)/profile";
import { useAuth } from "@/providers/AuthProvider";
import { useTheme } from "@/theme/ThemeProvider";
import { Colors, DashboardColors } from "@/theme/colors";
import { Radius } from "@/theme/radius";
import { Spacing } from "@/theme/spacing";
import { Typography } from "@/theme/typography";
import { showAlert } from "@/lib/alerts";
import { signOut } from "@/services/auth/auth.service";
import {
  getUserProfile,
  updateProfileDetails,
  type UserProfile,
} from "@/services/profile/profile.service";

jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/theme/ThemeProvider", () => ({
  useTheme: jest.fn(),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("react-native-keyboard-aware-scroll-view", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    KeyboardAwareScrollView: ({
      children,
      ...props
    }: {
      children: React.ReactNode;
    }) => React.createElement(View, props, children),
  };
});

jest.mock("@/lib/alerts", () => ({
  showAlert: jest.fn(),
}));

jest.mock("@/services/auth/auth.service", () => ({
  signOut: jest.fn(),
}));

jest.mock("@/services/profile/profile.service", () => ({
  getUserProfile: jest.fn(),
  updateProfileDetails: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const mockGetUserProfile = getUserProfile as jest.MockedFunction<
  typeof getUserProfile
>;
const mockUpdateProfileDetails = updateProfileDetails as jest.MockedFunction<
  typeof updateProfileDetails
>;
const mockSignOut = signOut as jest.MockedFunction<typeof signOut>;
const mockShowAlert = showAlert as jest.MockedFunction<typeof showAlert>;

const theme = {
  mode: "light",
  colors: Colors.light,
  dashboard: DashboardColors,
  spacing: Spacing,
  radius: Radius,
  typography: Typography,
} as ReturnType<typeof useTheme>;

const storedProfile: UserProfile = {
  user_id: "user-1",
  preferred_name: "Asha",
  age: 29,
  gender: "Female",
  height_cm: 165,
  weight_kg: 62.5,
  completed_stage: 4,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-24T10:00:00.000Z",
};

const signedInAuth = {
  user: {
    id: "user-1",
    email: "asha@example.com",
  },
  session: null,
  loading: false,
} as ReturnType<typeof useAuth>;

beforeEach(() => {
  jest.clearAllMocks();

  mockUseTheme.mockReturnValue(theme);
  mockUseAuth.mockReturnValue(signedInAuth);
  mockGetUserProfile.mockResolvedValue(storedProfile);
  mockSignOut.mockResolvedValue({ error: null });
});

describe("Profile screen", () => {
  it("shows the loading state while authentication is resolving", async () => {
    mockUseAuth.mockReturnValue({
      user: null,
      session: null,
      loading: true,
    });

    await render(<ProfileScreen />);

    expect(screen.getByText("Loading your profile...")).toBeTruthy();
    expect(mockGetUserProfile).not.toHaveBeenCalled();
  });

  it("loads and displays the existing profile details and read-only email", async () => {
    await render(<ProfileScreen />);

    expect(await screen.findByText("Asha")).toBeTruthy();
    expect(screen.getByText("asha@example.com")).toBeTruthy();
    expect(screen.getByText("29")).toBeTruthy();
    expect(screen.getByText("Female")).toBeTruthy();
    expect(screen.getByText("165 cm")).toBeTruthy();
    expect(screen.getByText("62.5 kg")).toBeTruthy();
    expect(screen.getByText("Edit Profile")).toBeTruthy();
    expect(mockGetUserProfile).toHaveBeenCalledWith("user-1");
  });

  it("shows Not set for empty optional fields", async () => {
    mockGetUserProfile.mockResolvedValue({
      ...storedProfile,
      gender: null,
      height_cm: null,
    });

    await render(<ProfileScreen />);

    expect(await screen.findByText("Asha")).toBeTruthy();
    expect(screen.getAllByText("Not set")).toHaveLength(2);
  });

  it("shows a missing-profile state without creating a row", async () => {
    mockGetUserProfile.mockResolvedValue(null);

    await render(<ProfileScreen />);

    expect(
      await screen.findByText("We couldn't find your profile."),
    ).toBeTruthy();
    expect(screen.queryByText("Edit Profile")).toBeNull();
  });

  it("shows a fetch error and retries", async () => {
    mockGetUserProfile
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce(storedProfile);

    await render(<ProfileScreen />);

    expect(
      await screen.findByText("Unable to load your profile. Please try again."),
    ).toBeTruthy();

    await fireEvent.press(screen.getByText("Try Again"));

    expect(await screen.findByText("Asha")).toBeTruthy();
    expect(mockGetUserProfile).toHaveBeenCalledTimes(2);
  });

  it("opens the edit form and discards draft changes on cancel", async () => {
    await render(<ProfileScreen />);
    await screen.findByText("Asha");

    await fireEvent.press(screen.getByRole("button", { name: "Edit Profile" }));

    expect(screen.getByLabelText("Preferred name").props.value).toBe("Asha");
    expect(screen.getByLabelText("Age").props.value).toBe("29");

    await fireEvent.changeText(
      screen.getByLabelText("Preferred name"),
      "Discarded Name",
    );
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByText("Asha")).toBeTruthy();
    expect(screen.queryByLabelText("Preferred name")).toBeNull();
    expect(mockUpdateProfileDetails).not.toHaveBeenCalled();
  });

  it("validates before saving and preserves the draft", async () => {
    await render(<ProfileScreen />);
    await screen.findByText("Asha");

    await fireEvent.press(screen.getByRole("button", { name: "Edit Profile" }));
    await fireEvent.changeText(screen.getByLabelText("Preferred name"), "   ");
    await fireEvent.press(screen.getByRole("button", { name: "Save Changes" }));

    expect(
      await screen.findByText("Please enter your preferred name."),
    ).toBeTruthy();
    expect(screen.getByLabelText("Preferred name").props.value).toBe("   ");
    expect(mockUpdateProfileDetails).not.toHaveBeenCalled();
  });

  it("saves edited details including unit conversions and shows success feedback", async () => {
    const savedProfile: UserProfile = {
      ...storedProfile,
      preferred_name: "Asha Rao",
      age: 30,
      gender: "Male",
      height_cm: 180,
      weight_kg: 63.5,
    };
    mockUpdateProfileDetails.mockResolvedValue(savedProfile);

    await render(<ProfileScreen />);
    await screen.findByText("Asha");

    await fireEvent.press(screen.getByRole("button", { name: "Edit Profile" }));
    await fireEvent.changeText(
      screen.getByLabelText("Preferred name"),
      "Asha Rao",
    );
    await fireEvent.changeText(screen.getByLabelText("Age"), "30");
    await fireEvent.press(screen.getByRole("button", { name: "Male" }));

    await fireEvent.press(
      screen.getByRole("button", { name: "Use feet and inches" }),
    );
    expect(screen.getByLabelText("Height").props.value).toBe("5");
    expect(screen.getByLabelText("Height inches").props.value).toBe("5");
    await fireEvent.changeText(screen.getByLabelText("Height inches"), "11");

    await fireEvent.press(screen.getByRole("button", { name: "Use pounds" }));
    expect(screen.getByLabelText("Weight").props.value).toBe("137.8");
    await fireEvent.changeText(screen.getByLabelText("Weight"), "140");

    await fireEvent.press(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(mockUpdateProfileDetails).toHaveBeenCalledWith("user-1", {
        preferred_name: "Asha Rao",
        age: 30,
        gender: "Male",
        height_cm: 180,
        weight_kg: 63.5,
      });
    });

    expect(await screen.findByText("Profile updated.")).toBeTruthy();
    expect(screen.getByText("Asha Rao")).toBeTruthy();
    expect(screen.getByText("30")).toBeTruthy();
    expect(screen.getByText("Male")).toBeTruthy();
    expect(screen.getByText("180 cm")).toBeTruthy();
    expect(screen.getByText("63.5 kg")).toBeTruthy();
    expect(screen.queryByLabelText("Preferred name")).toBeNull();
  });

  it("preserves the draft and shows an error when saving fails", async () => {
    mockUpdateProfileDetails.mockRejectedValue(new Error("offline"));

    await render(<ProfileScreen />);
    await screen.findByText("Asha");

    await fireEvent.press(screen.getByRole("button", { name: "Edit Profile" }));
    await fireEvent.changeText(
      screen.getByLabelText("Preferred name"),
      "Draft Name",
    );
    await fireEvent.press(screen.getByRole("button", { name: "Save Changes" }));

    expect(
      await screen.findByText(
        "We could not save your profile. Please try again.",
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText("Preferred name").props.value).toBe(
      "Draft Name",
    );
    expect(
      screen.getByRole("button", { name: "Save Changes" }),
    ).toBeTruthy();
    expect(screen.queryByText("Profile updated.")).toBeNull();
  });

  it("preserves Sign Out and reports sign-out failures", async () => {
    mockSignOut
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { message: "offline" } } as never);

    const { rerender } = await render(<ProfileScreen />);
    await screen.findByText("Asha");

    await fireEvent.press(screen.getByText("Sign Out"));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
    });

    await rerender(<ProfileScreen />);
    await fireEvent.press(screen.getByText("Sign Out"));

    await waitFor(() => {
      expect(mockShowAlert).toHaveBeenCalledWith(
        "Sign out failed",
        "offline",
      );
    });
  });
});
