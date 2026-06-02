import { SQLiteDataStore, defineEntity, defineMigration, defineMigrations, field } from "foundry-data";

const profileV1 = defineEntity("example.profile.v1", {
  collection: "example_profiles",
  fields: {
    id: field.id(),
    displayName: field.text(),
    legacyCode: field.text().nullable(),
    createdAt: field.datetime()
  }
});

const profileV2 = defineEntity("example.profile.v2", {
  collection: "example_profiles",
  fields: {
    id: field.id(),
    fullName: field.text(),
    normalizedName: field.text().nullable(),
    createdAt: field.datetime()
  }
});

const migrations = defineMigrations([
  defineMigration({
    id: "2026_06_02_001_profile_v2",
    description: "Rename displayName to fullName and remove legacyCode",
    async up(ctx) {
      await ctx.renameField({ target: profileV1, from: "displayName", to: "fullName" });
      await ctx.dropField({ target: profileV1, field: "legacyCode" });
      await ctx.addField({ target: profileV2, field: "normalizedName" });
      await ctx.transformRecords(
        profileV2,
        (profile) => ({
          normalizedName: profile.fullName.toLowerCase()
        }),
        { batchSize: 100 }
      );
    },
    async down(ctx) {
      await ctx.dropField({ target: profileV2, field: "normalizedName" });
      await ctx.renameField({ target: profileV2, from: "fullName", to: "displayName" });
      await ctx.addField({ target: profileV1, field: "legacyCode" });
    }
  })
]);

const data = new SQLiteDataStore({ path: ":memory:" });

await data.migrate([profileV1]);

const created = await data.repo(profileV1).create({
  displayName: "Ada Lovelace",
  legacyCode: "legacy",
  createdAt: new Date().toISOString()
});

const dryRun = await data.migrate({
  migrations,
  entities: [profileV2],
  dryRun: true
});

const up = await data.migrate({
  migrations,
  entities: [profileV2]
});

const migrated = await data.repo(profileV2).findById(created.id);

const down = await data.migrate({
  migrations,
  direction: "down",
  steps: 1
});

const rolledBack = await data.repo(profileV1).findById(created.id);

console.log(JSON.stringify({ dryRun, up, migrated, down, rolledBack }, null, 2));

await data.close();
