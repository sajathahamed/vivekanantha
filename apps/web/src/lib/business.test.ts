import assert from "node:assert/strict";
import test from "node:test";
import { applyDiscount, attendanceRate, netSalary } from "./utils";

test("attendance percentage matches present divided by enrolled", () => {
  assert.equal(attendanceRate(35, 40), 87.5);
  assert.equal(attendanceRate(0, 0), 0);
});

test("discounts never exceed the fee", () => {
  assert.deepEqual(applyDiscount(4000, { type: "percentage", value: 20 }), { discount: 800, total: 3200 });
  assert.deepEqual(applyDiscount(1000, { type: "fixed", value: 1500 }), { discount: 1000, total: 0 });
});

test("net salary subtracts deductions and advances", () => {
  assert.equal(netSalary({ base: 50000, allowances: 5000, bonuses: 2000, deductions: 3000, advances: 4000 }), 50000);
});
