/// <reference types="jest" />

import { supabase } from "@/lib/supabase/client";
import {
  addUserPOISelection,
  getActivePOICatalogue,
  getUserPOISelections,
  removeUserPOISelection,
  updateUserPOISelection,
} from "@/services/poi/poi.service";

jest.mock("@/lib/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
    },
    from: jest.fn(),
  },
}));

const mockedSupabase = supabase as unknown as {
  auth: {
    getSession: jest.Mock;
  };
  from: jest.Mock;
};

type QueryResult = {
  data: unknown;
  error: unknown;
};

type MockQuery = {
  select: jest.Mock;
  insert: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
  eq: jest.Mock;
  order: jest.Mock;
  single: jest.Mock;
  then: Promise<QueryResult>["then"];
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
};

function createQuery(result: QueryResult): MockQuery {
  const query = {} as MockQuery;
  const chain = () => query;

  query.select = jest.fn(chain);
  query.insert = jest.fn(chain);
  query.update = jest.fn(chain);
  query.delete = jest.fn(chain);
  query.eq = jest.fn(chain);
  query.order = jest.fn(chain);
  query.single = jest.fn(() => Promise.resolve(result));
  query.then = ((onFulfilled, onRejected) =>
    Promise.resolve(result).then(onFulfilled, onRejected)) as MockQuery["then"];

  return query;
}

beforeEach(() => {
  jest.clearAllMocks();

  mockedSupabase.auth.getSession.mockResolvedValue({
    data: {
      session: {
        user: {
          id: "user-1",
        },
      },
    },
    error: null,
  });
});

describe("POI service authentication guard", () => {
  it("rejects reads when there is no authenticated session", async () => {
    mockedSupabase.auth.getSession.mockResolvedValueOnce({
      data: {
        session: null,
      },
      error: null,
    });

    await expect(getUserPOISelections("user-1")).rejects.toThrow(
      "You must be signed in to manage your POI selections.",
    );
    expect(mockedSupabase.from).not.toHaveBeenCalled();
  });

  it("rejects access to another user's selections", async () => {
    mockedSupabase.auth.getSession.mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: "user-2",
          },
        },
      },
      error: null,
    });

    await expect(getUserPOISelections("user-1")).rejects.toThrow(
      "You can only manage your own POI selections.",
    );
    expect(mockedSupabase.from).not.toHaveBeenCalled();
  });
});

describe("POI service queries", () => {
  it("loads only active catalogue entries in category then name order", async () => {
    const query = createQuery({
      data: [],
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(getActivePOICatalogue()).resolves.toEqual([]);

    expect(mockedSupabase.from).toHaveBeenCalledWith("poi_catalogue");
    expect(query.select).toHaveBeenCalledWith(expect.any(String));
    expect(query.eq).toHaveBeenCalledWith("is_active", true);
    expect(query.order).toHaveBeenNthCalledWith(1, "category", {
      ascending: true,
    });
    expect(query.order).toHaveBeenNthCalledWith(2, "name", {
      ascending: true,
    });
  });

  it("filters user selections by the authenticated owner", async () => {
    const query = createQuery({
      data: [userSelection],
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(getUserPOISelections("user-1")).resolves.toEqual([
      userSelection,
    ]);

    expect(mockedSupabase.from).toHaveBeenCalledWith("user_pois");
    expect(query.select).toHaveBeenCalledWith(
      expect.stringContaining("poi_catalogue"),
    );
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(query.order).toHaveBeenCalledWith("created_at", {
      ascending: true,
    });
  });

  it("adds a selection without overriding database defaults", async () => {
    const query = createQuery({
      data: userSelection,
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(
      addUserPOISelection("user-1", "poi-1"),
    ).resolves.toEqual(userSelection);

    expect(query.insert).toHaveBeenCalledWith({
      user_id: "user-1",
      poi_id: "poi-1",
    });
    expect(query.insert.mock.calls[0][0]).not.toHaveProperty("status");
    expect(query.insert.mock.calls[0][0]).not.toHaveProperty("priority");
  });

  it("updates only the supplied fields and never overwrites status", async () => {
    const updatedSelection = {
      ...userSelection,
      baseline: "Current baseline",
      priority: "high",
    };
    const query = createQuery({
      data: updatedSelection,
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(
      updateUserPOISelection("user-1", "poi-1", {
        baseline: "Current baseline",
        priority: "high",
      }),
    ).resolves.toEqual(updatedSelection);

    expect(query.update).toHaveBeenCalledWith({
      baseline: "Current baseline",
      priority: "high",
    });
    expect(query.update.mock.calls[0][0]).not.toHaveProperty("status");
    expect(query.update.mock.calls[0][0]).not.toHaveProperty("target");
    expect(query.eq).toHaveBeenNthCalledWith(1, "user_id", "user-1");
    expect(query.eq).toHaveBeenNthCalledWith(2, "poi_id", "poi-1");
  });

  it("rejects an empty update before issuing a query", async () => {
    await expect(
      updateUserPOISelection("user-1", "poi-1", {}),
    ).rejects.toThrow("No POI selection updates were provided.");
    expect(mockedSupabase.from).not.toHaveBeenCalled();
  });

  it("reports when a delete did not remove a row", async () => {
    const query = createQuery({
      data: [],
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(removeUserPOISelection("user-1", "poi-1")).rejects.toThrow(
      "POI selection was not deleted.",
    );
  });
});
