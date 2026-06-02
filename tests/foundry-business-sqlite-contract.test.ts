import { SQLiteBusinessPersistence } from "../packages/foundry-business/src/index.js";
import { runBusinessRepositoryContractTests } from "./contracts/business-repository-contracts.js";

runBusinessRepositoryContractTests("SQLiteBusinessPersistence", () => {
  const repositories = new SQLiteBusinessPersistence({ path: ":memory:" });
  return {
    repositories,
    close() {
      repositories.close();
    }
  };
});
