/// <reference types="jest" />

import { fireEvent, render, screen } from "@testing-library/react-native";

import PoisScreen from "../app/(tabs)/pois";
import { useAuth } from "@/providers/AuthProvider";
import { useTheme } from "@/theme/ThemeProvider";
import { Colors } from "@/theme/colors";
import { Radius } from "@/theme/radius";
import { Spacing } from "@/theme/spacing";
import { Typography } from "@/theme/typography";
import {
  getActivePOICatalogue,
  getUserPOISelections,
} from "@/services/poi/poi.service";

jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/theme/ThemeProvider", () => ({
  useTheme: jest.fn(),
}));

jest.mock("@/services/poi/poi.service", () => ({
  getActivePOICatalogue: jest.fn(),
  getUserPOISelections: jest.fn(),
  addUserPOISelection: jest.fn(),
  updateUserPOISelection: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const mockGetActivePOICatalogue = getActivePOICatalogue as jest.MockedFunction<
  typeof getActivePOICatalogue
>;
const mockGetUserPOISelections = getUserPOISelections as jest.MockedFunction<
  typeof getUserPOISelections
>;

const theme = {
  mode: "light",
  colors: Colors.light,
  spacing: Spacing,
  radius: Radius,
  typography: Typography,
} as ReturnType<typeof useTheme>;

const catalogueItem = {
  id: "poi-1",
  name: "Diet",
  description: "Explore nutrition.",
  category: "Health & Wellness",
  is_active: true,
  created_at: "2026-12-13T00:00:00.000Z",
  updated_at: "2026-12-13T00:00:00.000Z",
};

const userSelection = {
  id: "selection-1",
  user_id: "user-1",
  poi_id: "poi-1",
  baseline: null,
  target: null,
  priority: "medium",
  status: "active",
  created_at: "2026-12-13T00:00:00.000Z",
  updated_at: "2026-12-13T00:00:00.000Z",
  poi_catalogue: catalogueItem,
} as const;

beforeEach(() => {
  jest.clearAllMocks();

  mockUseTheme.mockReturnValue(theme);
  mockGetActivePOICatalogue.mockResolvedValue([catalogueItem]);
  mockGetUserPOISelections.mockResolvedValue([userSelection]);
});

describe("POI management screen", () => {
  it("shows the loading state while authentication is resolving", async () => {
    mockUseAuth.mockReturnValue({
      user: null,
      session: null,
      loading: true,
    });

    await render(<PoisScreen />);

    expect(screen.getByText("Loading your POIs...")).toBeTruthy();
    expect(mockGetActivePOICatalogue).not.toHaveBeenCalled();
  });

  it("shows a sign-in prompt for unauthenticated users", async () => {
    mockUseAuth.mockReturnValue({
      user: null,
      session: null,
      loading: false,
    });

    await render(<PoisScreen />);

    expect(
      screen.getByText("Please sign in to manage your POIs."),
    ).toBeTruthy();
    expect(mockGetActivePOICatalogue).not.toHaveBeenCalled();
  });

  it("loads and displays the authenticated user's selections", async () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: "user-1",
      },
      session: null,
      loading: false,
    } as ReturnType<typeof useAuth>);

    await render(<PoisScreen />);

    expect(await screen.findByText("My POIs")).toBeTruthy();
    expect(screen.getByText("Your Selected POIs (1)")).toBeTruthy();
    expect(mockGetActivePOICatalogue).toHaveBeenCalledTimes(1);
    expect(mockGetUserPOISelections).toHaveBeenCalledWith("user-1");
  });

  it("retries after a load failure", async () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: "user-1",
      },
      session: null,
      loading: false,
    } as ReturnType<typeof useAuth>);
    mockGetActivePOICatalogue
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce([catalogueItem]);

    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    await render(<PoisScreen />);

    expect(
      await screen.findByText("Unable to load your POIs. Please try again."),
    ).toBeTruthy();

    await fireEvent.press(screen.getByText("Try Again"));

    expect(await screen.findByText("My POIs")).toBeTruthy();
    expect(mockGetActivePOICatalogue).toHaveBeenCalledTimes(2);

    consoleError.mockRestore();
  });
});
