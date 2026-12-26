/// <reference types="jest" />

import { supabase } from "@/lib/supabase/client";
import { getActivePOIs } from "@/services/poi/poi-catalogue.service";
import {
  addUserPOI,
  getUserPOIs,
  updateUserPOI,
} from "@/services/poi/user-poi.service";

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
  eq: jest.Mock;
  order: jest.Mock;
  single: jest.Mock;
  then: Promise<QueryResult>["then"];
};

const userPOI = {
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

describe("alternate POI catalogue service compatibility", () => {
  it("loads active catalogue entries with the canonical columns", async () => {
    const query = createQuery({
      data: [],
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(getActivePOIs()).resolves.toEqual([]);

    expect(mockedSupabase.from).toHaveBeenCalledWith("poi_catalogue");
    expect(query.select).toHaveBeenCalledWith(
      expect.stringContaining("updated_at"),
    );
    expect(query.eq).toHaveBeenCalledWith("is_active", true);
    expect(query.order).toHaveBeenNthCalledWith(1, "category", {
      ascending: true,
    });
    expect(query.order).toHaveBeenNthCalledWith(2, "name", {
      ascending: true,
    });
  });
});

describe("alternate user POI service security and compatibility", () => {
  it("rejects reads without an authenticated session", async () => {
    mockedSupabase.auth.getSession.mockResolvedValueOnce({
      data: {
        session: null,
      },
      error: null,
    });

    await expect(getUserPOIs("user-1")).rejects.toThrow(
      "You must be signed in to manage your POI selections.",
    );
    expect(mockedSupabase.from).not.toHaveBeenCalled();
  });

  it("rejects reads for another user's selections", async () => {
    await expect(getUserPOIs("user-2")).rejects.toThrow(
      "You can only manage your own POI selections.",
    );
    expect(mockedSupabase.from).not.toHaveBeenCalled();
  });

  it("scopes reads to the authenticated owner with explicit columns", async () => {
    const query = createQuery({
      data: [userPOI],
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(getUserPOIs("user-1")).resolves.toEqual([userPOI]);

    expect(mockedSupabase.from).toHaveBeenCalledWith("user_pois");
    expect(query.select).toHaveBeenCalledWith(
      expect.stringContaining("updated_at"),
    );
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(query.order).toHaveBeenCalledWith("created_at", {
      ascending: false,
    });
  });

  it("inserts only the authenticated owner and POI id", async () => {
    const query = createQuery({
      data: userPOI,
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(addUserPOI("user-1", "poi-1")).resolves.toEqual(userPOI);

    expect(query.insert).toHaveBeenCalledWith({
      user_id: "user-1",
      poi_id: "poi-1",
    });
    expect(query.insert.mock.calls[0][0]).not.toHaveProperty("status");
    expect(query.insert.mock.calls[0][0]).not.toHaveProperty("priority");
  });

  it("rejects updates before querying when signed out", async () => {
    mockedSupabase.auth.getSession.mockResolvedValueOnce({
      data: {
        session: null,
      },
      error: null,
    });

    await expect(updateUserPOI("selection-1", { status: "paused" })).rejects.toThrow(
      "You must be signed in to manage your POI selections.",
    );
    expect(mockedSupabase.from).not.toHaveBeenCalled();
  });

  it("rejects an empty update before querying", async () => {
    await expect(updateUserPOI("selection-1", {})).rejects.toThrow(
      "No POI selection updates were provided.",
    );
    expect(mockedSupabase.from).not.toHaveBeenCalled();
  });

  it("updates only supplied fields and scopes by authenticated owner and row id", async () => {
    const updatedPOI = {
      ...userPOI,
      target: "Move 30 minutes",
      status: "paused",
    };
    const query = createQuery({
      data: updatedPOI,
      error: null,
    });
    mockedSupabase.from.mockReturnValue(query);

    await expect(
      updateUserPOI("selection-1", {
        target: "Move 30 minutes",
        status: "paused",
      }),
    ).resolves.toEqual(updatedPOI);

    expect(query.update).toHaveBeenCalledWith({
      target: "Move 30 minutes",
      status: "paused",
    });
    expect(query.update.mock.calls[0][0]).not.toHaveProperty("baseline");
    expect(query.update.mock.calls[0][0]).not.toHaveProperty("priority");
    expect(query.eq).toHaveBeenNthCalledWith(1, "user_id", "user-1");
    expect(query.eq).toHaveBeenNthCalledWith(2, "id", "selection-1");
  });
});
