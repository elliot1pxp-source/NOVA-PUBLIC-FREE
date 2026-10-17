import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createOpenRouterAwareFetch, createProviderClients, getRetryPlan, normalizeKiloReasoningInRequest } from "./llm-providers";
import { hasMeaningfulThoughtText } from "./thought-utils";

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

describe("createProviderClients", () => {
  it("respects the earlier-reasoning toggle in the base provider configuration", () => {
    const clients = createProviderClients("primary-key", {
      primaryBaseURL: "https://api.kilo.ai/v1",
      fallbackBaseURL: "https://api.kilo.ai/v1",
      fallbackApiKey: "fallback-key",
      allowEarlierReasoningContent: false,
    });

    assert.equal(clients.reasoningState.allowEarlierReasoningContent, false);
  });
});

describe("normalizeKiloReasoningInRequest", () => {
  it("copies reasoning parts from earlier assistant messages into reasoning_content", () => {
    const body = {
      messages: [
        { role: "user", content: "Hi" },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Answer" },
            { type: "reasoning", text: "First thought" },
          ],
        },
        { role: "assistant", content: [{ type: "reasoning", text: "Second thought" }] },
      ],
    };

    const normalized = normalizeKiloReasoningInRequest(body) as any;

    assert.equal(normalized.messages[1].reasoning_content, "First thought");
    assert.equal(normalized.messages[2].reasoning_content, "Second thought");
  });

  it("backfills empty reasoning_content for assistant messages when needed", () => {
    const body = {
      messages: [
        { role: "user", content: "Hi" },
        {
          role: "assistant",
          content: [{ type: "text", text: "Answer" }],
        },
      ],
    };

    const normalized = normalizeKiloReasoningInRequest(body) as any;

    assert.equal(normalized.messages[1].reasoning_content, "");
  });

  it("removes earlier reasoning from the request when the toggle is off", () => {
    const body = {
      messages: [
        { role: "user", content: "Hi" },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Answer" },
            { type: "reasoning", text: "Should not be sent" },
          ],
          reasoning_content: "Should not be sent",
        },
      ],
    };

    const normalized = normalizeKiloReasoningInRequest(body, { allowEarlierReasoningContent: false }) as any;

    assert.equal(normalized.messages[1].reasoning_content, undefined);
    assert.deepEqual(normalized.messages[1].content, [{ type: "text", text: "Answer" }]);
  });

  it("normalizes Kilo bodies even when the fetch body is a stream-ish body", async () => {
    const seen: any[] = [];
    const fetcher = createOpenRouterAwareFetch(
      "https://api.kilo.ai/api/gateway/chat/completions",
      async (_input, init) => {
        const raw = init?.body;
        if (typeof raw === "string") {
          seen.push(JSON.parse(raw));
        } else if (raw instanceof Uint8Array) {
          seen.push(JSON.parse(new TextDecoder().decode(raw)));
        } else if (raw && typeof (raw as any).getReader === "function") {
          seen.push(JSON.parse(await new Response(raw as any).text()));
        }

        return new Response("ok", { status: 200, headers: { "Content-Type": "text/plain" } });
      },
      { allowEarlierReasoningContent: true, messageReasoningContent: [""] }
    );

    await fetcher("https://api.kilo.ai/api/gateway/chat/completions", {
      method: "POST",
      body: new TextEncoder().encode(
        JSON.stringify({
          messages: [
            { role: "user", content: "Hi" },
            { role: "assistant", content: [{ type: "text", text: "Hello" }] },
          ],
        })
      ),
    });

    assert.equal(seen[0].messages[1].reasoning_content, "");
  });
});

describe("hasMeaningfulThoughtText", () => {
  it("treats empty or dot-only reasoning as no visible thought", () => {
    assert.equal(hasMeaningfulThoughtText(""), false);
    assert.equal(hasMeaningfulThoughtText("."), false);
    assert.equal(hasMeaningfulThoughtText(" . "), false);
    assert.equal(hasMeaningfulThoughtText("..."), false);
    assert.equal(hasMeaningfulThoughtText("Need to inspect the code"), true);
  });
});
