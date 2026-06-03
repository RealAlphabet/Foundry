import { SQLiteDataStore, defineEntity, field } from "foundry-data";

const walletEntity = defineEntity("example.wallet", {
  collection: "example_wallets",
  fields: {
    id: field.id(),
    owner: field.subjectRef().indexed(),
    label: field.text().nullable(),
    createdAt: field.datetime().indexed()
  },
  indexes: [["owner"]]
});

const balanceEntity = defineEntity("example.balance", {
  collection: "example_balances",
  fields: {
    id: field.id(),
    walletId: field.text().indexed(),
    currencyCode: field.text().indexed(),
    amount: field.amount().default("0"),
    updatedAt: field.datetime().indexed()
  },
  indexes: [["walletId", "currencyCode"]]
});

const data = new SQLiteDataStore({ path: ":memory:" });

await data.migrate([walletEntity, balanceEntity]);

const owner = { type: "user", id: "usr_demo" };

await data.transaction.run(async (tx) => {
  const wallet = await tx.repo(walletEntity).create({
    owner,
    label: "Main wallet",
    createdAt: new Date().toISOString()
  });

  await tx.repo(balanceEntity).create({
    walletId: wallet.id,
    currencyCode: "credits",
    amount: "500",
    updatedAt: new Date().toISOString()
  });
});

const wallets = await data.repo(walletEntity).list({ where: { owner } });
const balances = await data.repo(balanceEntity).paginate({
  where: { currencyCode: "credits" },
  orderBy: [{ field: "updatedAt", direction: "desc" }],
  limit: 10
});

console.log(JSON.stringify({ wallets, balances }, null, 2));

await data.close();
