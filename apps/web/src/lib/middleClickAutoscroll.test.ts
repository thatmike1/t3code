import { expect, it } from "vite-plus/test";

import { autoscrollSpeed } from "./middleClickAutoscroll";

it("keeps a dead zone and accelerates in both directions up to a speed limit", () => {
  for (const distance of [-8, -1, 0, 1, 8]) expect(autoscrollSpeed(distance)).toBe(0);
  expect(autoscrollSpeed(30)).toBeGreaterThan(autoscrollSpeed(9));
  expect(autoscrollSpeed(100)).toBeGreaterThan(autoscrollSpeed(30) * 3);
  expect(autoscrollSpeed(-100)).toBe(-autoscrollSpeed(100));
  expect(autoscrollSpeed(10_000)).toBe(autoscrollSpeed(20_000));
});
