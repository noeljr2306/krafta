import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "@krafta/api-client";
import { applyApiFieldErrors, formErrorMessage } from "./form";

type Call = { name: string; message?: string; focus?: boolean };

function fakeForm() {
  const calls: Call[] = [];
  return {
    calls,
    setError(
      name: string,
      error: { type?: string; message?: string },
      options?: { shouldFocus?: boolean },
    ) {
      calls.push({ name, message: error.message, focus: options?.shouldFocus });
    },
  };
}

const validation = new ApiError(400, "VALIDATION_FAILED", "Invalid input", {
  fields: { email: ["Enter a valid email", "second"], password: "Too short" },
});

test("API field errors are set on the matching fields, focusing the first", () => {
  const form = fakeForm();
  const handled = applyApiFieldErrors(form as never, validation);
  assert.equal(handled, true);
  assert.deepEqual(form.calls, [
    { name: "email", message: "Enter a valid email", focus: true },
    { name: "password", message: "Too short", focus: false },
  ]);
});

test("errors without field details are not handled as field errors", () => {
  const form = fakeForm();
  const conflict = new ApiError(
    409,
    "EMAIL_TAKEN",
    "That email is already in use",
  );
  assert.equal(applyApiFieldErrors(form as never, conflict), false);
  assert.equal(applyApiFieldErrors(form as never, new Error("boom")), false);
  assert.equal(form.calls.length, 0);
});

test("formErrorMessage uses the API message or a generic fallback", () => {
  assert.equal(
    formErrorMessage(
      new ApiError(409, "EMAIL_TAKEN", "That email is already in use"),
    ),
    "That email is already in use",
  );
  assert.equal(
    formErrorMessage(new Error("internal detail")),
    "Something went wrong. Please try again.",
  );
  assert.equal(formErrorMessage(null, "Custom"), "Custom");
});
