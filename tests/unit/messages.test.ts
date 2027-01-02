import { errorMessage, formatTimeLeft, t } from "@/app/messages";

describe("errorMessage", () => {
  test("gives each code its own text", () => {
    expect(errorMessage({ code: "INVALID_CREDENTIALS" })).toBe("Wrong cashier ID or password.");
  });

  test.each(["SOMETHING_NEW", "UNEXPECTED_ANSWER", "constructor", ""])(
    "gives a general text for %p",
    (code) => {
      expect(errorMessage({ code })).toBe(t.unknownError);
    },
  );
});

test.each([
  [300, "5:00"],
  [240, "4:00"],
  [61, "1:01"],
  [9, "0:09"],
  [0, "0:00"],
])("formatTimeLeft(%i) is %s", (seconds, expected) => {
  expect(formatTimeLeft(seconds)).toBe(expected);
});
