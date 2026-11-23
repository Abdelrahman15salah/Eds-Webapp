import { config } from "../../config/env.js";
import { fakeMailer } from "./fake.driver.js";
import { smtpMailer } from "./smtp.driver.js";

// Picks the driver from MAIL_DRIVER (fake | smtp) on first use.
export const getMailer = () => {
  const d = config.mail.driver;
  if (d === "smtp") return smtpMailer;
  if (d === "fake") return fakeMailer;
  throw new Error(`Unknown MAIL_DRIVER "${d}"`);
};

export { fakeMailer };
