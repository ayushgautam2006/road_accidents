import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { getEnv } from '../config/env.js';
import { AdminUser } from '../models/AdminUser.js';

async function seedAdmin() {
  const env = getEnv();
  const email = env.ADMIN_SEED_EMAIL;
  const password = env.ADMIN_SEED_PASSWORD;
  const name = env.ADMIN_SEED_NAME;

  if (!email || !password) {
    throw new Error('ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD must be set in environment');
  }

  await connectDatabase(env.MONGODB_URI);

  const existing = await AdminUser.findOne({ email: email.toLowerCase() });
  if (existing) {
    console.log(`Superadmin already exists: ${existing.email}`);
    await disconnectDatabase();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await AdminUser.create({
    email: email.toLowerCase(),
    passwordHash,
    name,
    role: 'superadmin',
    isActive: true,
  });

  console.log(`Created superadmin account: ${admin.email} (${admin.id})`);
  await disconnectDatabase();
}

seedAdmin().catch((err) => {
  console.error('Seed admin failed:', err);
  process.exit(1);
});
