import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { SamplePreset } from '../../shared/types.js';

const STUDENT_ROWS = [
  ['NU-2601', 'Aarav Mehta', 'Computer Science', 'Junior', '94', '98%', 'aarav.m@northbridge.edu'],
  ['NU-2602', 'Sofia Alvarez', 'Data Science', 'Senior', '89', '94%', 'sofia.a@northbridge.edu'],
  ['NU-2603', 'Liam OConnor', 'Computer Science', 'Junior', '76', '88%', 'liam.o@northbridge.edu'],
  ['NU-2604', 'Maya Chen', 'AI & Robotics', 'Senior', '97', '99%', 'maya.c@northbridge.edu'],
  ['NU-2605', 'Noah Patel', 'Computer Science', 'Sophomore', '83', '91%', 'noah.p@northbridge.edu'],
  ['NU-2606', 'Elena Rostova', 'Data Science', 'Junior', '54', '74%', ''],
  ['NU-2607', 'Marcus Wright', 'Electrical Eng', 'Senior', '91', '95%', 'marcus.w@northbridge.edu'],
  ['NU-2608', 'Zara Hassan', 'AI & Robotics', 'Junior', '86', '92%', 'zara.h@northbridge.edu'],
  ['NU-2609', 'Daniel Kim', 'Computer Science', 'Sophomore', '68', '82%', 'daniel.k@northbridge.edu'],
  ['NU-2610', 'Chloe Bennett', 'Data Science', 'Senior', '92', '97%', 'chloe.b@northbridge.edu'],
];

const INVOICE_ROWS = [
  ['INV-401', '2026-11-04', 'Apex Lab Sensors', 'Hardware', '12', '$84.50', 'Paid'],
  ['INV-402', '2026-11-06', 'CloudScale Compute', 'Cloud Infra', '1', '$1,240.00', 'Paid'],
  ['INV-403', '2026-11-09', 'Precision Optics Co', 'Optics', '4', '$315.00', 'Pending'],
  ['INV-404', '2026-11-12', 'MicroFab Boards', 'PCB Mfg', '25', '$42.00', 'Paid'],
  ['INV-405', '2026-11-15', 'AeroFreight Logistics', 'Shipping', '3', '$195.00', 'Overdue'],
  ['INV-406', '2026-11-18', 'VoltEdge Power PSU', 'Hardware', '8', '$118.00', 'Paid'],
];

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStudentPhotoSvg(): string {
  const colX = [56, 175, 365, 575, 705, 845, 975];
  const headers = ['Student ID', 'Full Name', 'Department', 'Year', 'Midterm', 'Attend.', 'University Email'];

  const rowHeight = 46;
  const startY = 235;

  const rowsMarkup = STUDENT_ROWS.map((row, rIdx) => {
    const y = startY + (rIdx + 1) * rowHeight;
    const bg = rIdx % 2 === 0 ? '#FFFFFF' : '#F6F8FB';
    const cells = row
      .map((val, cIdx) => {
        const display = val || '—';
        const color = !val ? '#B91C1C' : cIdx === 4 && Number(val) < 60 ? '#B45309' : '#1E293B';
        const weight = cIdx === 0 ? '600' : '400';
        return `<text x="${colX[cIdx] + 10}" y="${y + 29}" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="${weight}" fill="${color}">${escapeXml(display)}</text>`;
      })
      .join('\n');

    return `
      <rect x="52" y="${y}" width="1176" height="${rowHeight}" fill="${bg}" stroke="#CBD5E1" stroke-width="1"/>
      ${cells}
    `;
  }).join('\n');

  const headerCells = headers
    .map(
      (h, cIdx) =>
        `<text x="${colX[cIdx] + 10}" y="${startY + 30}" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="700" fill="#FFFFFF">${escapeXml(h)}</text>`,
    )
    .join('\n');

  const vLines = colX
    .slice(1)
    .map(
      (x) =>
        `<line x1="${x}" y1="${startY}" x2="${x}" y2="${startY + (STUDENT_ROWS.length + 1) * rowHeight}" stroke="#CBD5E1" stroke-width="1"/>`,
    )
    .join('\n');

  return `<svg width="1280" height="820" xmlns="http://www.w3.org/2000/svg">
    <rect width="1280" height="820" fill="#E2DFD7"/>
    <g transform="rotate(-0.6 640 410)">
      <rect x="28" y="28" width="1224" height="764" rx="8" fill="#FCFBF7" stroke="#CBD5E1" stroke-width="2"/>
      <rect x="52" y="54" width="1176" height="106" rx="4" fill="#1E3A8A"/>
      <text x="80" y="98" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="700" fill="#FFFFFF">NORTHBRIDGE UNIVERSITY — OFFICIAL CLASS ROSTER</text>
      <text x="80" y="134" font-family="Arial, Helvetica, sans-serif" font-size="17" fill="#DBEAFE">Course: CS-304 Applied Algorithms  |  Term: Fall 2026  |  Registrar Sheet #A-19</text>
      <text x="56" y="202" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="600" fill="#334155">Instructor: Dr. R. Vance   •   Midterm Evaluation &amp; Attendance Roll</text>
      <rect x="52" y="${startY}" width="1176" height="${rowHeight}" fill="#2563EB" stroke="#1D4ED8" stroke-width="1"/>
      ${headerCells}
      ${rowsMarkup}
      ${vLines}
      <text x="56" y="760" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#64748B">Verified Department Printout • Page 1 of 1 • Confidential Academic Record</text>
    </g>
  </svg>`;
}

function buildInvoicePhotoSvg(): string {
  const colX = [56, 175, 325, 585, 745, 845, 1025];
  const headers = ['Invoice ID', 'Date', 'Vendor Name', 'Category', 'Qty', 'Unit Price', 'Status'];
  const rowHeight = 52;
  const startY = 230;

  const rowsMarkup = INVOICE_ROWS.map((row, rIdx) => {
    const y = startY + (rIdx + 1) * rowHeight;
    const bg = rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    const cells = row
      .map((val, cIdx) => {
        const color = val === 'Overdue' ? '#B91C1C' : val === 'Pending' ? '#B45309' : '#0F172A';
        return `<text x="${colX[cIdx] + 10}" y="${y + 33}" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="${cIdx === 0 || cIdx === 6 ? '600' : '400'}" fill="${color}">${escapeXml(val)}</text>`;
      })
      .join('\n');

    return `
      <rect x="52" y="${y}" width="1176" height="${rowHeight}" fill="${bg}" stroke="#CBD5E1" stroke-width="1"/>
      ${cells}
    `;
  }).join('\n');

  const headerCells = headers
    .map(
      (h, cIdx) =>
        `<text x="${colX[cIdx] + 10}" y="${startY + 34}" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="700" fill="#FFFFFF">${escapeXml(h)}</text>`,
    )
    .join('\n');

  return `<svg width="1280" height="680" xmlns="http://www.w3.org/2000/svg">
    <rect width="1280" height="680" fill="#E5E7EB"/>
    <rect x="28" y="28" width="1224" height="624" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
    <rect x="52" y="54" width="1176" height="106" rx="4" fill="#064E3B"/>
    <text x="80" y="98" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="700" fill="#FFFFFF">PROCUREMENT &amp; VENDOR EXPENSE LEDGER</text>
    <text x="80" y="134" font-family="Arial, Helvetica, sans-serif" font-size="17" fill="#D1FAE5">Q4 Robotics Lab Hardware &amp; Infrastructure Purchases  |  FY 2026</text>
    <text x="56" y="200" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="600" fill="#334155">Scanned Accounts Payable Sheet — Cost Center #402</text>
    <rect x="52" y="${startY}" width="1176" height="${rowHeight}" fill="#059669"/>
    ${headerCells}
    ${rowsMarkup}
    <text x="56" y="622" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#64748B">Accounts Payable Archive Copy • Subject to Monthly Audit</text>
  </svg>`;
}

export const RAW_NOTES_SAMPLE = `Hackathon Project Team Check-In Notes (Nov 2026)
Team: Alpha Robotics, Lead: Priya Nair, Track: Edge AI, Score: 92, Status: Approved
Team: BioPulse Lab, Lead: Marcus Cole, Track: HealthTech, Score: 88, Status: Approved
Team: GridSense, Lead: Hannah Park, Track: CleanTech, Score: 79, Status: Review
Team: FinGuard AI, Lead: Devon Brooks, Track: FinTech, Score: 95, Status: Approved
Team: AgroVision, Lead: Mateo Silva, Track: Robotics, Score: 84, Status: Approved
Team: VoxBridge, Lead: Claire Wu, Track: Accessibility, Score: 90, Status: Approved`;

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'student-roster-photo',
    title: 'Student List Photo (Northbridge Univ.)',
    subtitle: '10 students • 7 columns • Optical Photo Input',
    badge: 'Photo Example',
    kind: 'image',
    previewUrl: '/samples/student-roster-photo.png',
    description: 'Realistic photographed university roster table with student IDs, departments, midterm scores, attendance, and an intentional missing email for AI quality auditing.',
  },
  {
    id: 'vendor-ledger-photo',
    title: 'Procurement Ledger Photo',
    subtitle: '6 invoices • Currency & Status columns',
    badge: 'Photo Example',
    kind: 'image',
    previewUrl: '/samples/vendor-ledger-photo.png',
    description: 'Scanned accounts payable hardware invoice table ready for Excel formulas, PDF report, or PowerPoint summary.',
  },
  {
    id: 'hackathon-notes',
    title: 'Messy Team Check-In Notes',
    subtitle: 'Unstructured text -> Structured Table',
    badge: 'Raw Text',
    kind: 'text',
    description: 'Unstructured plain-text meeting notes showing how the AI Brain turns messy text into Word, PowerPoint, Excel, and SQL.',
  },
];

export function getSamplesDir(): string {
  const bundledDir = path.resolve(process.cwd(), 'public', 'samples');
  if (fs.existsSync(path.join(bundledDir, 'student-roster-photo.png'))) {
    return bundledDir;
  }
  const isServerless = Boolean(
    process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT,
  );
  return isServerless ? '/tmp/pixie-samples' : bundledDir;
}

export async function ensureSampleAssets(): Promise<void> {
  const dir = getSamplesDir();
  const studentPath = path.join(dir, 'student-roster-photo.png');
  const invoicePath = path.join(dir, 'vendor-ledger-photo.png');

  if (fs.existsSync(studentPath) && fs.existsSync(invoicePath)) {
    return;
  }

  try {
    fs.mkdirSync(dir, { recursive: true });
    await sharp(Buffer.from(buildStudentPhotoSvg())).png().toFile(studentPath);
    await sharp(Buffer.from(buildInvoicePhotoSvg())).png().toFile(invoicePath);
  } catch {
    // Fallback to writable /tmp directory on read-only serverless filesystems
    const tmpDir = '/tmp/pixie-samples';
    fs.mkdirSync(tmpDir, { recursive: true });
    await sharp(Buffer.from(buildStudentPhotoSvg())).png().toFile(path.join(tmpDir, 'student-roster-photo.png'));
    await sharp(Buffer.from(buildInvoicePhotoSvg())).png().toFile(path.join(tmpDir, 'vendor-ledger-photo.png'));
  }
}
