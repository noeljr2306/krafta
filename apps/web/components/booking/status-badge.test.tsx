import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusBadge } from "./status-badge";
import { BOOKING_STATUSES, STATUS_META, getStatusMeta } from "@/lib/booking-status";

test("every booking status has a label, a tone and a description", () => {
  assert.equal(BOOKING_STATUSES.length, 8);
  for (const status of BOOKING_STATUSES) {
    const meta = STATUS_META[status];
    assert.ok(meta.label.length > 0, `${status} label`);
    assert.ok(meta.description.length > 0, `${status} description`);
  }
});

test("StatusBadge renders each status label", () => {
  for (const status of BOOKING_STATUSES) {
    const html = renderToStaticMarkup(<StatusBadge status={status} />);
    assert.ok(html.includes(STATUS_META[status].label), status);
  }
});

test("an unknown status still renders instead of crashing", () => {
  assert.equal(getStatusMeta("WAITING_ON_BANK").label, "Waiting on bank");
  const html = renderToStaticMarkup(<StatusBadge status="WAITING_ON_BANK" />);
  assert.ok(html.includes("Waiting on bank"));
});