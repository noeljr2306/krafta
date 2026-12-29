import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";

import type { Prisma } from "@prisma/client";
import request, { type Response } from "supertest";

import { BookingsService } from "../src/bookings/bookings.service.js";
import { ConsoleNotifier } from "../src/notifications/console-notifier.js";
import { EmailNotifier } from "../src/notifications/email-notifier.js";
import { NotificationsService } from "../src/notifications/notifications.service.js";
import { type Message, Notifier } from "../src/notifications/notifier.js";
import { PaymentProvider } from "../src/payments/payment-provider.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { race } from "./support/race.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const HOUR = 60 * 60 * 1000;
const PRICE = 15_000;
const CUSTOMER = "customer@private.example";
const PRO = "pro@private.example";
const ADMIN = "admin@private.example";
const ADMIN_2 = "admin2@private.example";
/** Text that must stay in the app. */
const PRIVATE = /1 Test Street|Leaking pipe|Bad work|Photos checked|08030000000|private\.example/;

describe("notifications", () => {
  let databaseUrl: string;
  let test: TestApp;
  let prisma: PrismaService;
  let customer: SignedIn;
  let pro: SignedIn;
  let admin: SignedIn;
  let technicianId: string;
  let sent: Message[];
  /** What sending does. A test can replace it. */
  let send: (message: Message) => Promise<void>;

  before(async () => {
    databaseUrl = await createTestDatabase("notifications");
    test = await createTestApp(databaseUrl);
    prisma = test.app.get(PrismaService);
    [customer, pro, admin] = await Promise.all([
      signUp(test, CUSTOMER),
      signUp(test, PRO, "PROFESSIONAL"),
      signUp(test, ADMIN, "ADMIN"),
    ]);
    const [, former] = await Promise.all([signUp(test, ADMIN_2, "ADMIN"), signUp(test, "former@private.example", "ADMIN")]);
    await prisma.user.update({ where: { id: former.userId }, data: { deactivatedAt: new Date() } });
    await prisma.user.updateMany({ data: { phone: "08030000000" } });
    const complete = {
      ...{ title: "Plumber", bio: "Leaks", categoryList: ["Plumbing"], city: "Lagos", area: "Yaba" },
      ...{ applicationStatus: "APPROVED", idDocumentKey: "id-documents/unused.jpg" },
    } satisfies Prisma.TechnicianUpdateInput;
    technicianId = (await prisma.technician.update({ where: { userId: pro.userId }, data: complete })).id;
  });
  after(() => test.app.close());
  beforeEach(() => {
    sent = [];
    send = (message) => {
      sent.push(message);
      return Promise.resolve();
    };
    mock.method(test.app.get(Notifier, { strict: false }), "send", (message: Message) => send(message));
  });
  afterEach(async () => {
    await settled();
    mock.restoreAll();
  });

  const settled = () => test.app.get(NotificationsService, { strict: false }).settled();
  const post = async (caller: SignedIn, path: string, body?: object): Promise<Response> =>
    request(test.app.getHttpServer()).post(`/v1/${path}`).auth(caller.accessToken, { type: "bearer" }).send(body);
  const request201 = async (): Promise<string> => {
    const body = { technicianId, description: "Leaking pipe", address: "1 Test Street" };
    const res = await post(customer, "bookings", body);
    assert.equal(res.status, 201, res.text);
    return res.body.id as string;
  };
  const add = async (data: Partial<Prisma.BookingUncheckedCreateInput> = {}) =>
    prisma.booking.create({
      data: { customerId: customer.userId, technicianId, description: "Leaking pipe", address: "1 Test Street", ...data },
    });
  const HELD = {
    ...{ status: "PAID", priceQuoted: PRICE, paymentMethod: "ESCROW", escrowStatus: "HELD" },
    ledgerEntries: { create: { type: "HOLD", amount: PRICE, provider: "simulated", reference: "ref" } },
  } satisfies Partial<Prisma.BookingUncheckedCreateInput>;
  const DISPUTED = { ...HELD, status: "DISPUTED", escrowStatus: "DISPUTED" } as const;
  const statusOf = async (id: string) => (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;

  /** Everything sent since the last look, as "address: subject", sorted. Checks that it is private enough. */
  const take = async (): Promise<string[]> => {
    await settled();
    const taken = sent.splice(0);
    for (const { subject, text } of taken) assert.doesNotMatch(`${subject}\n${text}`, PRIVATE);
    return taken.map(({ to, subject }) => `${to}: ${subject}`).sort();
  };
  const act = async (caller: SignedIn, id: string, action: string, body?: object) => {
    const res = await post(caller, `bookings/${id}/${action}`, body);
    assert.equal(res.status, 200, res.text);
  };

  it("sends one message for each event of a paid booking", async () => {
    const id = await request201();
    assert.deepEqual(await take(), [`${PRO}: You have a new booking request`]);

    await act(pro, id, "accept", { priceQuoted: PRICE, scheduledFor: new Date(Date.now() + 24 * HOUR).toISOString() });
    await settled();
    assert.match(sent[0]?.text ?? "", /Price: NGN 15,000\. Date: .+\n\nBooking: /s);
    assert.ok(sent[0]?.text.includes(id));
    assert.deepEqual(await take(), [`${CUSTOMER}: Your booking was accepted`]);

    await act(customer, id, "pay", { method: "ESCROW" });
    assert.deepEqual(await take(), [`${PRO}: Your customer has paid`]);
    await act(pro, id, "work-done");
    await settled();
    assert.match(sent[0]?.text ?? "", /Sign in before \w+day.+ to release the payment/);
    assert.deepEqual(await take(), [`${CUSTOMER}: Your job was marked as done`]);
    await act(customer, id, "release");
    assert.deepEqual(await take(), [`${PRO}: Your payment was released`]);
  });

  it("tells the customer about a rejection", async () => {
    const { id } = await add();
    await act(pro, id, "reject");
    assert.deepEqual(await take(), [`${CUSTOMER}: Your booking was not accepted`]);
  });

  it("tells the professional and every active admin about a dispute, and both sides about the decision", async () => {
    for (const [resolution, outcome] of [["RELEASE", /released/], ["REFUND", /refunded/]] as const) {
      const { id } = await add(HELD);
      await act(customer, id, "dispute", { reason: "Bad work" });
      assert.deepEqual(await take(), [
        `${ADMIN_2}: A dispute needs a decision`,
        `${ADMIN}: A dispute needs a decision`,
        `${PRO}: A booking is in dispute`,
      ]);
      const res = await post(admin, `admin/bookings/${id}/resolve`, { resolution, note: "Photos checked" });
      assert.equal(res.status, 200, res.text);
      await settled();
      for (const { text } of sent) assert.match(text, outcome);
      assert.deepEqual(await take(), [`${CUSTOMER}: Your dispute was resolved`, `${PRO}: The dispute was resolved`]);
    }
  });

  it("tells the professional about an automatic release, once", async () => {
    const past = new Date(Date.now() - HOUR);
    await add({ ...HELD, workDoneAt: past, escrowDeadline: past });
    const bookings = test.app.get(BookingsService, { strict: false });
    assert.equal((await bookings.releaseDue()).released, 1);
    assert.equal((await bookings.releaseDue()).released, 0);
    assert.deepEqual(await take(), [`${PRO}: Your payment was released`]);
  });

  it("tells the professional about each verification result", async () => {
    const pending = () => prisma.technician.update({ where: { id: technicianId }, data: { applicationStatus: "PENDING" } });
    const decide = (action: string, body?: object) => post(admin, `admin/technicians/${technicianId}/${action}`, body);
    await pending();
    assert.equal((await decide("reject", { reason: "Blurred photo" })).status, 200);
    await settled();
    assert.match(sent[0]?.text ?? "", /Blurred photo/);
    assert.deepEqual(await take(), [`${PRO}: Your profile was not approved`]);
    assert.equal((await decide("approve")).status, 409);
    assert.deepEqual(await take(), []);

    await pending();
    const statuses = (await Promise.all([decide("approve"), decide("approve")])).map(({ status }) => status).sort();
    assert.deepEqual(statuses, [200, 409]);
    assert.deepEqual(await take(), [`${PRO}: Your profile was approved`]);
  });

  it("sends once when two requests race, and nothing for a refused or undone change", async () => {
    const { id } = await add(HELD);
    const release = () => post(customer, `bookings/${id}/release`);
    const responses = await race(databaseUrl, id, release, release);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    assert.deepEqual(await take(), [`${PRO}: Your payment was released`]);

    const accepted = await add({ status: "ACCEPTED", priceQuoted: PRICE });
    mock.method(test.app.get(PaymentProvider, { strict: false }), "hold", () => Promise.reject(new Error("down")));
    assert.equal((await post(customer, `bookings/${accepted.id}/pay`, { method: "ESCROW" })).status, 502);
    assert.equal((await post(pro, `bookings/${accepted.id}/work-done`)).status, 409);
    assert.deepEqual(await take(), []);
  });

  it("sends nothing when the commit itself fails", async () => {
    const { id } = await add();
    // A deferred trigger runs at the commit, after everything inside the transaction has succeeded.
    await prisma.$executeRaw`CREATE FUNCTION refuse_commit() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'refused at commit'; END $$`;
    await prisma.$executeRaw`CREATE CONSTRAINT TRIGGER refuse_commit AFTER UPDATE ON "Booking"
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_commit()`;
    try {
      assert.equal((await post(pro, `bookings/${id}/reject`)).status, 500);
    } finally {
      await prisma.$executeRaw`DROP FUNCTION refuse_commit() CASCADE`;
    }
    assert.equal(await statusOf(id), "PENDING");
    assert.deepEqual(await take(), []);
    await act(pro, id, "reject");
    assert.equal((await take()).length, 1);
  });

  it("keeps the change when an email fails, tells the others, and logs no address", async () => {
    const { id } = await add(DISPUTED);
    const deliver = send;
    send = (message) =>
      message.to === PRO ? Promise.reject(new Error("The email was not accepted")) : deliver(message);
    const res = await post(admin, `admin/bookings/${id}/resolve`, { resolution: "REFUND", note: "Photos checked" });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(await take(), [`${CUSTOMER}: Your dispute was resolved`]);
    assert.equal(await statusOf(id), "CANCELLED");
    assert.equal(await prisma.ledgerEntry.count({ where: { bookingId: id, type: "REFUND" } }), 1);

    const lines = test.logs.filter(({ bookingId, msg }) => bookingId === id && msg === "Notification was not sent");
    assert.equal(lines.length, 1);
    assert.deepEqual([lines[0]?.event, lines[0]?.userId], ["resolved-refund", pro.userId]);
    assert.doesNotMatch(JSON.stringify(lines), /private\.example/);
  });

  it("answers without waiting for a slow email, and closing waits for it", async () => {
    const { id } = await add();
    let finish = (): void => undefined;
    const started = new Promise<void>((start) => {
      send = () =>
        new Promise((done) => {
          finish = done;
          start();
        });
    });
    await act(pro, id, "reject");
    await started;

    let closed = false;
    const closing = test.app.get(NotificationsService, { strict: false }).onApplicationShutdown().then(() => (closed = true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(closed, false);
    finish();
    await closing;
  });

  it("does not write to a deactivated user", async () => {
    const { id } = await add();
    await prisma.user.update({ where: { id: customer.userId }, data: { deactivatedAt: new Date() } });
    try {
      await act(pro, id, "reject");
      assert.deepEqual(await take(), []);
    } finally {
      await prisma.user.update({ where: { id: customer.userId }, data: { deactivatedAt: null } });
    }
  });

  it("uses the console without email settings, and Resend with them", async () => {
    mock.restoreAll();
    const console = test.app.get(Notifier, { strict: false });
    assert.ok(console instanceof ConsoleNotifier);
    await console.send({ to: CUSTOMER, subject: "Hello", text: "Text" });
    assert.ok(test.logs.some(({ to, subject }) => to === CUSTOMER && subject === "Hello"));

    const settings = { RESEND_API_KEY: "re_unused", EMAIL_FROM: "no-reply@example.com" };
    const live = await createTestApp(databaseUrl, [], settings);
    try {
      assert.ok(live.app.get(Notifier, { strict: false }) instanceof EmailNotifier);
    } finally {
      await live.app.close();
    }
  });
});
