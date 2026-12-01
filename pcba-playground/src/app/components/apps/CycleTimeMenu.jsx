'use client';
import Link from 'next/link';

export default function CycleTimeMenu() {
  return (
    <Link
      href="/cycletime"
      style={{
        display: 'block',
        padding: '10px 16px',
        textDecoration: 'none',
        fontWeight: 600,
        color: '#2563eb',
      }}
    >
      ⏱️ CycleTime Tracker
    </Link>
  );
}