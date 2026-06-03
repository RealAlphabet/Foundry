import { createFoundryKernel } from "./foundation.js";

const core = createFoundryKernel();

const port = Number(process.env.PORT ?? 3000);
core.app.listen(port, () => {
  console.info(`Foundry Kernel listening on http://localhost:${port}`);
});
