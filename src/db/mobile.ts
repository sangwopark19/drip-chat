import { sql } from "drizzle-orm";
import { boolean, check, pgTable, text, uuid } from "drizzle-orm/pg-core";
export const mobileEnvironment = pgTable(
  "mobile_environment",
  {
    singleton: boolean("singleton").primaryKey().default(true),
    realm: text("realm").notNull(),
    dbId: uuid("environment_id").unique().notNull(),
  },
  (t) => [check("mobile_singleton", sql`${t.singleton}`)],
).enableRLS();
