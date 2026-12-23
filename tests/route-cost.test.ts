import { expect, it } from "vitest";
import { routeCost } from "../lib/route-cost";

const route = { inputPerMillion: 0.15, outputPerMillion: 0.5, estTotal1kIn1kOut: 0.00065 };

it("scales both sides of the selected route consistently", () => {
  expect(routeCost(route, "1K")).toBe(0.00065);
  expect(routeCost(route, "1M")).toBe(0.65);
});

it("distinguishes free routes from missing quotes", () => {
  expect(routeCost(null, "1K")).toBeNull();
  expect(routeCost({ ...route, isFreeUpstream: true }, "1M")).toBe(0);
});
