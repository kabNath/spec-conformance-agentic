import "./env.mjs";
import { clerkSetup } from "@clerk/testing/playwright";
export default async function () { await clerkSetup(); }
