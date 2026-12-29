import { describe, expect, it } from "vitest";
import {
  RhombusError,
  createRhombus,
  doorUnlockConfig,
  rhombusConfig,
} from "../../apps/api/src/owner-slice/rhombus-api.js";

const KEY = "test-key-not-a-real-one";
const DOOR = "nwhis3R4QpedFIsebI-7XQ";

type Call = { url: string; headers: Record<string, string>; body: unknown };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeNet(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      headers: { ...(init?.headers as Record<string, string> | undefined) },
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return Promise.resolve(answer(call));
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe("door unlock settings", () => {
  it("needs both an API key and a 22 character door id", () => {
    expect(doorUnlockConfig({}).config).toBeNull();
    expect(
      doorUnlockConfig({ BYRDVIEW_RHOMBUS_API_KEY: KEY }).off,
    ).toContain("BYRDVIEW_RHOMBUS_DOOR_UUID");
    expect(
      doorUnlockConfig({
        BYRDVIEW_RHOMBUS_API_KEY: KEY,
        BYRDVIEW_RHOMBUS_DOOR_UUID: "short",
      }).config,
    ).toBeNull();
    expect(
      doorUnlockConfig({
        BYRDVIEW_RHOMBUS_API_KEY: KEY,
        BYRDVIEW_RHOMBUS_DOOR_UUID: DOOR,
      }).config,
    ).toMatchObject({ doorUuid: DOOR, apiKey: KEY });
  });

  it("does not print the key when unlock is off", () => {
    const short = doorUnlockConfig({ BYRDVIEW_RHOMBUS_API_KEY: "short-key" });
    expect(short.off).not.toContain("short-key");
  });
});

describe("remote unlock at Rhombus", () => {
  it("posts the door id and treats SUCCESS as an accepted command", async () => {
    const { calls, fetchImpl } = fakeNet(() => json({ type: "SUCCESS" }));
    const config = rhombusConfig({ BYRDVIEW_RHOMBUS_API_KEY: KEY }).config;
    if (!config) throw new Error("config");
    const rhombus = createRhombus(config, fetchImpl);
    const result = await rhombus.unlockDoor(DOOR);
    expect(result.outcome).toBe("ACCEPTED");
    expect(result.detail).toContain("not proof the lock moved");
    expect(calls[0]?.url).toBe(
      "https://api2.rhombussystems.com/api/accesscontrol/unlockAccessControlledDoor",
    );
    expect(calls[0]?.body).toEqual({ accessControlledDoorUuid: DOOR });
    expect(calls[0]?.headers).toMatchObject({
      "x-auth-scheme": "api-token",
      "x-auth-apikey": KEY,
    });
  });

  it("treats type ERROR as refused without retrying", async () => {
    const { calls, fetchImpl } = fakeNet(() =>
      json({ type: "ERROR", errorType: "DOOR_OFFLINE" }),
    );
    const config = rhombusConfig({ BYRDVIEW_RHOMBUS_API_KEY: KEY }).config;
    if (!config) throw new Error("config");
    const result = await createRhombus(config, fetchImpl).unlockDoor(DOOR);
    expect(result).toEqual({
      outcome: "REFUSED",
      detail:
        "Rhombus did not accept the unlock (DOOR_OFFLINE). The lock was not asked again.",
    });
    expect(calls).toHaveLength(1);
  });

  it("names a refused key without repeating it", async () => {
    const { fetchImpl } = fakeNet(() => json({}, 401));
    const config = rhombusConfig({ BYRDVIEW_RHOMBUS_API_KEY: KEY }).config;
    if (!config) throw new Error("config");
    const error = await createRhombus(config, fetchImpl)
      .unlockDoor(DOOR)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RhombusError);
    expect((error as RhombusError).code).toBe("REFUSED");
    expect((error as RhombusError).message).not.toContain(KEY);
  });

  it("refuses a door id that is not a Rhombus id before calling the network", async () => {
    const { calls, fetchImpl } = fakeNet(() => json({ type: "SUCCESS" }));
    const config = rhombusConfig({ BYRDVIEW_RHOMBUS_API_KEY: KEY }).config;
    if (!config) throw new Error("config");
    await expect(
      createRhombus(config, fetchImpl).unlockDoor("bad"),
    ).rejects.toMatchObject({ code: "BAD_ANSWER" });
    expect(calls).toHaveLength(0);
  });
});
