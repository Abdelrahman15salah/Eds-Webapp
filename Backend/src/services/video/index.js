import { config } from "../../config/env.js";
import { fakeVideo } from "./fake.driver.js";
import { bunnyVideo } from "./bunny.driver.js";

// Picks the driver from VIDEO_DRIVER (fake | bunny) on first use.
export const getVideoHost = () => {
  const d = config.video.driver;
  if (d === "bunny") return bunnyVideo;
  if (d === "fake") return fakeVideo;
  throw new Error(`Unknown VIDEO_DRIVER "${d}"`);
};

export { fakeVideo };
