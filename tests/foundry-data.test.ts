import { registerDataRepositoryContractTests, SQLiteDataStore } from "foundry-data";

registerDataRepositoryContractTests({
  name: "SQLiteDataStore",
  createStore() {
    return new SQLiteDataStore({ path: ":memory:" });
  }
});
