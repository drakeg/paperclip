import { describe, expect, it } from "vitest";
import { classifyAdapterFailureForRecovery } from "./service.js";

const failedAt = new Date("2026-12-22T08:00:00.000Z");
const run = (overrides: Record<string, unknown> = {}) => ({
  errorCode: "provider_quota", error: "You've hit your usage limit. Try again at 10:25 AM.",
  resultJson: {}, finishedAt: failedAt, ...overrides,
});

describe("provider quota recovery timing", () => {
  it("reads the reset clock from when the run failed, not from each later check", () => {
    expect(classifyAdapterFailureForRecovery(run(), new Date("2026-12-22T09:00:00.000Z")))
      .toMatchObject({ kind: "provider_quota", retryAt: new Date("2026-12-22T10:25:00.000Z") });
    // Hours after the reset, the wait is over. It must not move to tomorrow.
    const later = new Date("2026-12-22T15:00:00.000Z");
    expect(classifyAdapterFailureForRecovery(run(), later)).toMatchObject({ kind: "provider_quota", retryAt: later });
  });

  it("releases a wait whose saved retry time passed", () => {
    const later = new Date("2026-12-22T15:00:00.000Z");
    expect(classifyAdapterFailureForRecovery(run({ error: "usage limit reached",
      resultJson: { retryNotBefore: "2026-12-22T10:25:00.000Z" } }), later))
      .toMatchObject({ kind: "provider_quota", retryAt: later, parsedResetTime: true });
  });
});
