import mongoose, { Schema } from 'mongoose';
import { randomBytes, scrypt as _scrypt } from "node:crypto";
import { promisify } from "node:util";
import * as dotenv from 'dotenv';

const scrypt = promisify(_scrypt);


dotenv.config({ path: '../.env' });

// This creates the exact $scrypt$ hash format your auth route expects
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `$scrypt$N=16384,r=8,p=1$${salt.toString("base64")}$${derived.toString("base64")}`;
}

const StaffUserSchema = new Schema({
  fullName: { type: String, required: true },
  username: { type: String, required: true, unique: true },
  email: { type: String, unique: true, sparse: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, required: true, default: 'staff' },
  isActive: { type: Boolean, default: true },
  totpEnabled: { type: Boolean, default: false },
  totpSecret: { type: String, select: false },
}, { collection: 'staff_users', timestamps: true });

const StaffUser = (mongoose.models.StaffUser || mongoose.model('StaffUser', StaffUserSchema)) as mongoose.Model<any>;

type StaffRole = 'admin' | 'staff';

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  if (i === -1) return undefined;
  return process.argv[i + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function parseRole(value: string | undefined): StaffRole {
  const role = (value || 'admin').trim().toLowerCase();
  if (role === 'admin' || role === 'staff') return role;
  console.error(`❌ Invalid role "${value}". Use --role admin or --role staff.`);
  process.exit(1);
}

async function createStaffUser() {
  const MONGO_URI = process.env.MONGODB_URI || process.env.MONGO_URI;

  if (!MONGO_URI) {
    console.error("❌ Error: MONGODB_URI or MONGO_URI is not set in your .env file.");
    process.exit(1);
  }

  const role = parseRole(argValue('--role') || process.env.STAFF_ROLE);
  const username = (argValue('--username') || process.env.STAFF_USERNAME || (role === 'admin' ? 'admin' : 'scanner-staff')).trim().toLowerCase();
  const password = argValue('--password') || process.env.STAFF_PASSWORD || (role === 'admin' ? 'SuperSecretAdminPassword123!' : 'ScannerStaffPass123!');
  const fullName = (argValue('--full-name') || process.env.STAFF_FULL_NAME || (role === 'admin' ? 'System Administrator' : 'Scanner Staff')).trim();
  const emailRaw = (argValue('--email') || process.env.STAFF_EMAIL || (role === 'admin' ? 'admin@example.com' : '')).trim().toLowerCase();
  const email = emailRaw || undefined;
  const forceReset = hasFlag('--reset-password');

  if (!/^[a-z0-9._-]{3,64}$/.test(username)) {
    console.error('❌ Username must be 3-64 chars: a-z, 0-9, dot, underscore, dash.');
    process.exit(1);
  }
  if (password.length < 12) {
    console.error('❌ Password must be at least 12 characters.');
    process.exit(1);
  }
  if (!fullName) {
    console.error('❌ Full name is required.');
    process.exit(1);
  }

  try {
    console.log("⏳ Connecting to database...");
    await mongoose.connect(MONGO_URI);
    console.log("✅ Connected.");

    const existing = await StaffUser.findOne({ username });
    if (existing) {
      if (forceReset) {
        existing.passwordHash = await hashPassword(password);
        existing.role = role;
        existing.fullName = fullName;
        if (email) existing.email = email;
        existing.isActive = true;
        await existing.save();
        console.log(`✅ Updated existing user '${username}' (${role}) and reset password.`);
      } else {
        console.log(`⚠️ Staff user '${username}' already exists (role: ${existing.role}). Use --reset-password to update it.`);
      }
      process.exit(0);
    }

    console.log("🔐 Hashing password...");
    const passwordHash = await hashPassword(password);

    console.log(`👤 Creating ${role} user...`);
    const user = await StaffUser.create({
      fullName,
      username,
      ...(email ? { email } : {}),
      passwordHash,
      role,
      isActive: true,
    });

    console.log(`\n🎉 ${role === 'admin' ? 'Admin' : 'Staff'} created successfully!`);
    console.log("--------------------------------------------------");
    console.log(`Username: ${username}`);
    console.log(`Password: ${password}`);
    console.log(`Role:     ${user.role}`);
    console.log("Access:   " + (user.role === 'admin' ? 'full admin console' : 'participants + live scanner only'));
    console.log("--------------------------------------------------");
    console.log("You can now log in at /staff/login\n");

  } catch (error) {
    console.error("❌ Failed to create staff user:", error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

createStaffUser();
