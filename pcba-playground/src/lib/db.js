import mysql from 'mysql2/promise';

// ตรวจสอบว่าตั้งค่า .env.local ครบก่อนใช้งาน
const requiredEnv = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
for (const key of requiredEnv) {
  if (!process.env[key]) {
    console.error(`❌ Missing required environment variable: ${key}`);
  }
}

// ใช้ globalThis เพื่อป้องกันการสร้าง Connection Pool ซ้ำเวลา Next.js รีโหลดตอนพัฒนา
const globalForDb = globalThis;

const pool =
  globalForDb.mysqlPool ||
  mysql.createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    allowPublicKeyRetrieval: true, // <-- เพิ่มบรรทัดนี้
  });

if (process.env.NODE_ENV !== 'production') {
  globalForDb.mysqlPool = pool;
}

export default pool;