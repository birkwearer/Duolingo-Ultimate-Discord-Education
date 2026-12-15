import dotenv from "dotenv";
import mongoose from "mongoose";
import { freeDuolingoAccount } from "./services/freeService";

dotenv.config();

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0].trim()) {
    throw new Error("Usage: npm run free -- <banned Discord ID or Duolingo username or ID>");
  }
  if (!process.env.MONGODB_URI) {
    throw new Error("Missing required environment variable: MONGODB_URI");
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    await freeDuolingoAccount(args[0]);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error("Failed to free Duolingo account:", error);
  process.exitCode = 1;
});
