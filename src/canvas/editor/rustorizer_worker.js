import { executeRustorizerModule } from "./rustorizer_wasi.js";

self.onmessage = ({ data: { module, image, config } }) => {
  try {
    self.postMessage({ result: executeRustorizerModule(module, image, config) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
