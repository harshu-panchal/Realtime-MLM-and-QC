import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/**
 * For laundry scripts run on their own (seed, createAdmin, ...). The server itself
 * connects in app/core/startup.js. Laundry data lives in the main database, in the
 * laundry_* collections, so this uses the same MONGO_URI from backend/.env.
 */
async function connectDB() {
  dotenv.config({ path: [path.join(BACKEND_DIR, '.env.local'), path.join(BACKEND_DIR, '.env')], quiet: true });
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGO_URI is not set in backend/.env');
  }

  const conn = await mongoose.connect(uri);
  console.log(`MongoDB connected: ${conn.connection.host}`);
  return conn;
}

export { connectDB };
