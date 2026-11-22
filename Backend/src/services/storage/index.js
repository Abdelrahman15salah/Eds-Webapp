import { config } from "../../config/env.js";
import { fakeStorage } from "./fake.driver.js";
import { r2Storage } from "./r2.driver.js";

// Picks the driver from STORAGE_DRIVER (fake | r2) on first use.
export const getStorage = () => {
  const d = config.storage.driver;
  if (d === "r2") return r2Storage;
  if (d === "fake") return fakeStorage;
  throw new Error(`Unknown STORAGE_DRIVER "${d}"`);
};

export { fakeStorage };
