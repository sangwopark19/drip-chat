"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { manageCase } from "@/lib/access/reports";
import { requireAdmin } from "@/lib/session";

export async function manageMessageReport(id: string, action: "claim" | "read" | "close") {
  const actor = await requireAdmin();
  if (!z.enum(["claim", "read", "close"]).safeParse(action).success) return null;
  const result = await manageCase(db, actor.id, id, action);
  if (result === true) refresh();
  return result;
}
