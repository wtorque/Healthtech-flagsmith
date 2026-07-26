const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

async function main() {
  const p = new PrismaClient();
  const users = await p.user.findMany({ select: { email: true, role: true, isActive: true } });
  console.log('Users:', JSON.stringify(users, null, 2));
  
  // Test password for admin
  const admin = await p.user.findUnique({ where: { email: 'admin@hospital.com' } });
  if (admin) {
    const valid = await bcrypt.compare('Admin@123456', admin.password);
    console.log('Admin password valid:', valid);
  } else {
    console.log('Admin user NOT FOUND');
  }
  
  await p.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
