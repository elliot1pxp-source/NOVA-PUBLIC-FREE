import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getRetryPlan } from "./llm-providers";

describe("getRetryPlan", () => {
  it("retries the same provider/model before switching model/provider", () => {
    const plan = getRetryPlan({
      modelId: "instant",
      hasFallback: true,
      primaryModels: { instant: "p-primary" },
      fallbackModels: { instant: "p-fallback" },
    });

    assert.deepEqual(
      plan.map((attempt) => ({
        provider: attempt.provider,
        modelId: attempt.modelId,
      })),
      [
        { provider: "primary", modelId: "p-primary" },
        { provider: "primary", modelId: "p-primary" },
        { provider: "primary", modelId: "p-fallback" },
        { provider: "fallback", modelId: "p-primary" },
        { provider: "fallback", modelId: "p-fallback" },
      ]
    );
  });
});
