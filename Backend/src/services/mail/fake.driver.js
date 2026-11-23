// Collects emails in memory instead of sending them (development and tests).
const outbox = [];
let failNext = 0;

export const fakeMailer = {
  name: "fake",
  async send(mail) {
    if (failNext > 0) {
      failNext -= 1;
      throw new Error("fake mail failure");
    }
    outbox.push({ ...mail, sentAt: new Date() });
  },

  // --- test helpers ---
  outbox,
  reset() {
    outbox.length = 0;
    failNext = 0;
  },
  failNext(n = 1) {
    failNext = n;
  },
};
