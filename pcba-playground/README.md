# CycleTime Tracker (PCBA Playground Module)

ระบบบันทึกและวิเคราะห์ข้อมูล Cycle Time ในสายการผลิต พัฒนาและจัดโครงสร้างตามมาตรฐาน `pcba-playground` (Next.js App Router + MySQL)

## Tech Stack
- **Framework:** Next.js (App Router)
- **Database:** MySQL 8.0+ (`mysql2`)
- **Export:** `exceljs` (ส่งออกรายงาน `.xlsx`)
- **Frontend UI:** Bootstrap 5, Chart.js, Select2, SortableJS, SweetAlert2

---

## โครงสร้างไฟล์ (Folder Structure)
- `doc/database.sql` — สคริปต์สร้างฐานข้อมูล `cycletime_db` และตารางทั้งหมด (`config_master`, `config_staff`, `log_time_study`, `summary_matrix`)
- `src/lib/db.js` — การเชื่อมต่อ MySQL แบบ Connection Pool
- `src/lib/excelService.js` — ฟังก์ชันสร้างไฟล์ Excel สำหรับ Dashboard และ Summary Matrix
- `src/app/api/cycletime/[...slug]/route.js` — Backend API ทั้งหมดของระบบ
- `src/app/cycletime/page.jsx` — หน้าเว็บหลักของ CycleTime Tracker
- `src/app/components/apps/CycleTimeMenu.jsx` — Component เมนูสำหรับเชื่อมเข้ากับ Sidebar/Nav ของเว็บกลาง
- `public/cycletime/` — ไฟล์หน้าเว็บ Frontend (`index.html`, `style.css`, `app.js`)

---

## ขั้นตอนการติดตั้งและรันระบบ (Deployment Guide)

### 1. เตรียมฐานข้อมูล (Database Setup)
นำเข้าไฟล์ `doc/database.sql` เข้าสู่ MySQL Server เพื่อสร้างฐานข้อมูล `cycletime_db` และตารางที่จำเป็นทั้งหมด:
```bash
mysql -u <username> -p < doc/database.sql