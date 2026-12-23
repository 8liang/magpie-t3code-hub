import { describe, expect, test } from "bun:test";
import { renderUiPage } from "../src/hub/ui";

interface FakeNode {
  textContent: string;
  className: string;
  addEventListener(type: string, handler: () => void): void;
  replaceChildren(...children: unknown[]): void;
}

interface FakeRequest {
  path: string;
  init?: { headers?: Record<string, string> };
}

async function runUi(status: number, payload: unknown) {
  const nodes = new Map<string, FakeNode>();
  const getNode = (id: string): FakeNode => {
    let node = nodes.get(id);
    if (!node) {
      node = {
        textContent: "",
        className: "",
        addEventListener() {},
        replaceChildren() {},
      };
      nodes.set(id, node);
    }
    return node;
  };
  let reloads = 0;
  const requests: FakeRequest[] = [];

  const uiToken = "test-ui-token";
  const html = renderUiPage({ uiToken, initialState: null });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error("UI page has no inline script");

  const fakeDocument = {
    documentElement: { lang: "en-US" },
    getElementById: getNode,
    createElement: () => getNode("created"),
  };
  const fakeFetch = async (path: string, init?: { headers?: Record<string, string> }) => {
    requests.push({ path, init });
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  const run = new Function(
    "document",
    "navigator",
    "location",
    "fetch",
    "setTimeout",
    "clearTimeout",
    script,
  );
  run(
    fakeDocument,
    { language: "en-US" },
    { reload: () => { reloads += 1; } },
    fakeFetch,
    setTimeout,
    clearTimeout,
  );
  await Bun.sleep(0);
  return { reloads, requests, toast: nodes.get("toast") };
}

describe("hub UI page", () => {
  test("reloads automatically when the UI API answers 401", async () => {
    const result = await runUi(401, { error: "unauthorized" });
    expect(result.reloads).toBe(1);
    expect(result.requests[0]?.path).toBe("./api/ui/state");
    expect(result.requests[0]?.init?.headers?.["x-ui-token"]).toBe("test-ui-token");
    expect(result.toast?.textContent ?? "").toBe("");
  });

  test("still shows non-401 errors without reloading", async () => {
    const result = await runUi(500, { error: "boom" });
    expect(result.reloads).toBe(0);
    expect(result.toast?.textContent).toBe("boom");
    expect(result.toast?.className).toContain("error");
  });
});
