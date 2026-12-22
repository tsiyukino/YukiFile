import { expect, test } from "vitest";

import { offerKit } from "./kit.js";

test("everything the SDK hands a plugin is there", async () => {
  offerKit();
  const sdk = (await import("/@yukifile/sdk.js" as string)) as Record<string, unknown>;
  const missing = Object.keys(sdk).filter((name) => sdk[name] === undefined);
  expect(missing).toEqual([]);
  // And the other way: what the page offers can be imported by name.
  const { yukifile } = globalThis as unknown as { yukifile: Record<string, unknown> };
  expect(Object.keys(yukifile).filter((name) => !(name in sdk))).toEqual([]);
});
