import { describe, expect, it } from "vitest";
import {
  webhookEventIds,
  webhookLogLine,
} from "../../apps/api/src/owner-slice/ingress.js";

const organization = {
  version: "2",
  activityTrigger: "MOTION_HUMAN",
  summary: "Jane Doe seen at Front Door",
  deviceUuid: "camera-uuid",
  location: "location-uuid",
  deviceType: "CAMERA",
  timestampMs: 1712678400000,
  alertUuid: "alert-uuid",
  durationSec: 10,
  thumbnailLocation: "us-west-2",
  clipLocationMap: { "camera-uuid": "us-west-2" },
};

const rule = {
  uuid: "event-uuid",
  orgUuid: "org-uuid",
  ruleUuid: "rule-uuid",
  triggeredTimestampMs: 1712678400000,
  deviceEvents: [
    {
      eventUuid: "device-event-uuid",
      deviceUuid: "camera-uuid",
      deviceType: "CAMERA",
      locationUuid: "location-uuid",
      timestampMs: 1712678400000,
      activities: ["MOTION_HUMAN", 7],
      faceName: "Jane Doe",
    },
  ],
  ruleTriggers: [{ type: "DEVICE_ACTIVITY_EVENT" }],
};

function parse(line: string) {
  expect(line.startsWith("Camera webhook {")).toBe(true);
  return JSON.parse(line.slice("Camera webhook ".length)) as Record<
    string,
    unknown
  >;
}

describe("camera webhook log line", () => {
  it("keeps the lookup identifiers, the summary, and the thumbnail and clip storage of an organization webhook", () => {
    expect(webhookEventIds(organization)).toEqual({
      version: "2",
      alertUuid: "alert-uuid",
      deviceUuid: "camera-uuid",
      deviceType: "CAMERA",
      location: "location-uuid",
      activityTrigger: "MOTION_HUMAN",
      timestampMs: 1712678400000,
      durationSec: 10,
      summary: "Jane Doe seen at Front Door",
      thumbnailLocation: "us-west-2",
      clipLocationMap: { "camera-uuid": "us-west-2" },
      fields: Object.keys(organization),
    });
    expect(
      webhookEventIds({
        summary: "x".repeat(400),
        thumbnailLocation: { region: "us-west-2" },
        clipLocationMap: { a: { region: "us-east-1" }, b: 7 },
      }),
    ).toEqual({
      summary: "x".repeat(300),
      thumbnailLocation: "us-west-2",
      clipLocationMap: { a: "us-east-1" },
      fields: ["summary", "thumbnailLocation", "clipLocationMap"],
    });
    const line = webhookLogLine({
      connectionId: "9977ce8e0201fdda1a544f19804e3849",
      status: 200,
      result: "IGNORED",
      proof: "sha256",
      bytes: 321,
      alerts: [],
      body: organization,
    });
    expect(parse(line)).toMatchObject({
      connection: "9977ce8e0201fdda1a544f19804e3849",
      status: 200,
      result: "IGNORED",
      proof: "sha256",
      bytes: 321,
      event: {
        alertUuid: "alert-uuid",
        deviceUuid: "camera-uuid",
        summary: "Jane Doe seen at Front Door",
        thumbnailLocation: "us-west-2",
      },
    });
  });

  it("keeps the rule, the event, and each device event of a rule webhook", () => {
    expect(webhookEventIds(rule)).toEqual({
      uuid: "event-uuid",
      orgUuid: "org-uuid",
      ruleUuid: "rule-uuid",
      triggeredTimestampMs: 1712678400000,
      deviceEvents: [
        {
          eventUuid: "device-event-uuid",
          deviceUuid: "camera-uuid",
          deviceType: "CAMERA",
          locationUuid: "location-uuid",
          timestampMs: 1712678400000,
          activities: ["MOTION_HUMAN"],
        },
      ],
      fields: Object.keys(rule),
    });
  });

  it("says which signature headers arrived on a refused call and prints nothing from the body", () => {
    const line = webhookLogLine({
      connectionId: "9977ce8e0201fdda1a544f19804e3849",
      status: 401,
      result: "BAD_SIGNATURE",
      bytes: 321,
      signatureHeaders: {
        sha256: true,
        sha1: false,
        timestamp: true,
        timestampSignature: true,
        shared: false,
      },
    });
    expect(parse(line)).toEqual({
      connection: "9977ce8e0201fdda1a544f19804e3849",
      status: 401,
      result: "BAD_SIGNATURE",
      bytes: 321,
      signatureHeaders: {
        sha256: true,
        sha1: false,
        timestamp: true,
        timestampSignature: true,
        shared: false,
      },
    });
  });

  it("stays on one line when a value carries a line break, and has no event for a body that is not an object", () => {
    const line = webhookLogLine({
      connectionId: "9977ce8e0201fdda1a544f19804e3849",
      status: 200,
      result: "STORED_UNRECOGNIZED",
      body: { deviceUuid: 'cam\nCamera webhook {"status":201}' },
    });
    expect(line.split("\n")).toHaveLength(1);
    expect(webhookEventIds([organization])).toBeNull();
    expect(webhookEventIds("text")).toBeNull();
    expect(
      parse(
        webhookLogLine({
          connectionId: "9977ce8e0201fdda1a544f19804e3849",
          status: 200,
          result: "STORED_UNRECOGNIZED",
          body: [organization],
        }),
      ),
    ).not.toHaveProperty("event");
  });
});
