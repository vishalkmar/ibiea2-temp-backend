import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

// Seeds reference data + demo accounts. Idempotent-ish (uses INSERT IGNORE / REPLACE).
const SEGMENTS = [
  ['developers', 'Real Estate Developers', 'Building2', 'Residential, commercial & mixed-use developers — 2026 spotlight.', 1, 1],
  ['builders', 'Builders', 'HardHat', 'Construction firms executing development projects.', 0, 2],
  ['consultants', 'Property Consultants', 'Handshake', 'Brokerage, advisory and transaction firms.', 0, 3],
  ['interior', 'Interior Designers', 'Sofa', 'Residential and commercial interior studios.', 0, 4],
  ['decor', 'Home Decor Brands', 'Lamp', 'Furnishing, fixtures and decorative brands.', 0, 5],
  ['materials', 'Construction Materials', 'Package', 'Manufacturers and distributors of materials.', 0, 6],
  ['smarthome', 'Smart Home Technology', 'Cpu', 'Home automation, IoT and connected living.', 0, 7],
  ['architects', 'Architects', 'Compass', 'Architectural design and planning practices.', 0, 8],
  ['infrastructure', 'Infrastructure Companies', 'Construction', 'Large-scale infrastructure & engineering.', 0, 9],
  ['finance', 'Financial & Mortgage', 'Landmark', 'Banks, NBFCs and mortgage providers.', 0, 10],
  ['proptech', 'PropTech', 'Rocket', 'Technology platforms across the property lifecycle.', 0, 11],
];

const PACKAGES = [
  ['startup', 'Startup Stall', JSON.stringify(['Compact stall', '2 passes', 'Directory listing', 'Logo on website']), 0, 0],
  ['standard', 'Standard', JSON.stringify(['Standard stall', '4 passes', 'Featured listing', 'Logo + signage', 'Matchmaking']), 1, 0],
  ['premium', 'Premium', JSON.stringify(['Premium stall', '8 passes', 'Priority placement', 'Speaking slot', 'Full lead tools']), 0, 0],
  ['developer', 'Developer Showcase', JSON.stringify(['Large footprint', '10 passes', 'Projects Showcase', 'Home carousel', 'Dedicated project pages']), 0, 1],
];

const TIERS = [
  ['title', 'Title Sponsor', 'Exclusive event-wide title association.', 1],
  ['platinum', 'Platinum', 'Premium visibility across stage, signage and digital.', 2],
  ['gold', 'Gold', 'Strong brand presence with speaking opportunities.', 3],
  ['silver', 'Silver', 'Foundational brand association and visibility.', 4],
];

const CATEGORIES = [
  ['dev-year', 'Developer Awards (2026 Theme)', 'Developer of the Year', 'Outstanding excellence across delivery, innovation and impact.', 1, 1],
  ['mixed-use', 'Developer Awards (2026 Theme)', 'Best Mixed-Use Project', 'Most outstanding mixed-use development.', 1, 2],
  ['masterplan', 'Developer Awards (2026 Theme)', 'Best Master-Planned Community', 'Excellence in master-planned community development.', 1, 3],
  ['residential', 'Developer Awards (2026 Theme)', 'Best Residential Project', 'The finest residential development of the year.', 1, 4],
  ['proptech-innov', 'Industry Excellence', 'PropTech Innovation Award', 'Most innovative property technology platform.', 0, 5],
  ['interior-exc', 'Industry Excellence', 'Interior Design Excellence', 'Exceptional residential or commercial interior design.', 0, 6],
  ['architect', 'Industry Excellence', 'Architectural Design Award', 'Outstanding architectural vision and execution.', 0, 7],
  ['sustainable', 'Industry Excellence', 'Sustainable Development Award', 'Benchmark in sustainable, green development.', 0, 8],
  ['smart-home', 'Industry Excellence', 'Smart Home Solution of the Year', 'Best connected-living solution.', 0, 9],
  ['leader', 'Special Recognition', 'Real Estate Business Leader of the Year', 'Overall industry leadership honour.', 0, 10],
  ['lifetime', 'Special Recognition', 'Lifetime Achievement Award', 'A lifetime of contribution to the industry.', 0, 11],
  ['rising', 'Special Recognition', 'Rising Star Award', 'Emerging companies making early impact.', 0, 12],
];

async function seed() {
  // Segments
  for (const s of SEGMENTS) {
    await pool.execute(
      `INSERT INTO segments (id,name,icon,descr,featured,sort_order) VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), descr=VALUES(descr)`, s);
  }
  // Packages
  for (const p of PACKAGES) {
    await pool.execute(
      `INSERT INTO exhibitor_packages (id,name,features,popular,themed) VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), features=VALUES(features)`, p);
  }
  // Sponsor tiers
  for (const t of TIERS) {
    await pool.execute(
      `INSERT INTO sponsor_tiers (id,name,scope,sort_order) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), scope=VALUES(scope)`, t);
  }
  // Award categories
  for (const c of CATEGORIES) {
    await pool.execute(
      `INSERT INTO award_categories (id,grp,name,descr,themed,sort_order) VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), descr=VALUES(descr)`, c);
  }
  // Stalls — 5 rows x 8 cols
  const tiers = ['Startup', 'Standard', 'Premium', 'Developer'];
  let n = 1;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 8; col++) {
      const tier = tiers[Math.min(Math.floor(col / 2), 3)];
      const id = `S${n}`;
      await pool.execute(
        `INSERT INTO stalls (id,label,dimensions,tier,pos_x,pos_y,width,height,proximity,status)
         VALUES (?,?,?,?,?,?,?,?,?, 'available')
         ON DUPLICATE KEY UPDATE tier=VALUES(tier)`,
        [id, `Stall ${n}`, tier === 'Developer' ? '6m x 6m' : '4m x 3m', tier,
         60 + col * 90, 60 + row * 80, 70, 60,
         row === 0 ? 'Near Main Entrance' : row === 4 ? 'Near Networking Lounge' : 'Central Hall']);
      n++;
    }
  }

  // Theme setting
  await pool.execute(
    `INSERT INTO site_settings (\`key\`,\`value\`) VALUES ('theme', ?)
     ON DUPLICATE KEY UPDATE \`value\`=VALUES(\`value\`)`,
    [JSON.stringify({
      name: 'Real Estate Developers & Their Projects',
      featuredSegment: 'developers',
      description: 'The 2026 spotlight falls on real estate developers and their flagship projects.',
    })]);

  // Demo accounts (password: "password123")
  const hash = await bcrypt.hash('password123', 10);
  const accounts = [
    ['Sultan Admin', 'super@ibiea.com', 'super_admin', 'IBIEA'],
    ['Maryam Ops', 'ops@ibiea.com', 'ops_admin', 'IBIEA'],
    ['Yusuf Finance', 'finance@ibiea.com', 'finance_admin', 'IBIEA'],
    ['Azure Developments', 'exhibitor@ibiea.com', 'exhibitor', 'Azure Developments'],
    ['Oman National Bank', 'sponsor@ibiea.com', 'sponsor', 'Oman National Bank'],
  ];
  for (const [name, email, role, company] of accounts) {
    await pool.execute(
      `INSERT INTO users (name,email,role,company,password_hash) VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE role=VALUES(role)`,
      [name, email, role, company, hash]);
  }

  // ---- Demo operational data so dashboards show live content ----
  const exUser = await pool.execute(`SELECT id FROM users WHERE email='exhibitor@ibiea.com'`).then(r => r[0][0]?.id);
  const spUser = await pool.execute(`SELECT id FROM users WHERE email='sponsor@ibiea.com'`).then(r => r[0][0]?.id);

  // Confirmed exhibitor linked to exhibitor@ibiea.com, on stall S12
  await pool.execute(`UPDATE stalls SET status='booked', hold_until=NULL WHERE id='S12'`);
  await pool.execute(
    `INSERT INTO exhibitors (id, user_id, company, segment_id, description, email, phone, package_id, stall_id, pass_quota, status)
     VALUES (1, :uid, 'Azure Developments', 'developers', 'A leading developer of residential and mixed-use communities across Oman.', 'exhibitor@ibiea.com', '+968 1234 5678', 'developer', 'S12', 10, 'confirmed')
     ON DUPLICATE KEY UPDATE user_id=:uid, status='confirmed', stall_id='S12', pass_quota=10`, { uid: exUser });

  // A few exhibitors for the admin list (varied payment states)
  const moreEx = [
    [2, 'Gulf Cement Co.', 'materials', 'S5', 'standard', 'in_progress'],
    [3, 'SmartLiving IoT', 'smarthome', 'S21', 'premium', 'confirmed'],
    [4, 'Muscat Interiors', 'interior', null, 'startup', 'unpaid'],
  ];
  for (const [id, company, seg, stall, pkg, status] of moreEx) {
    await pool.execute(
      `INSERT INTO exhibitors (id, company, segment_id, stall_id, package_id, status)
       VALUES (:id,:company,:seg,:stall,:pkg,:status)
       ON DUPLICATE KEY UPDATE status=:status`,
      { id, company, seg, stall, pkg, status });
  }

  // Developer project for Azure (featured on home carousel)
  await pool.execute(
    `INSERT INTO developer_projects (id, exhibitor_id, name, location, proj_type, launch_status, description, featured)
     VALUES (1, 1, 'Azure Bay Residences', 'Muscat', 'Residential', 'Upcoming', 'A waterfront residential community.', 1)
     ON DUPLICATE KEY UPDATE name=VALUES(name)`);

  // Leads for the exhibitor dashboard
  const leads = [
    ['John Visitor', 'Gulf Investments', 'Director', 'john@gulf.com', 'hot', 'Follow up'],
    ['Sara Buyer', 'Muscat Holdings', 'Buyer', 'sara@muscat.om', 'warm', ''],
    ['Ahmed Trade', 'Salalah Builders', 'Procurement', 'ahmed@salalah.om', 'cold', 'Quote sent'],
    ['Lina Media', 'Oman Property Mag', 'Journalist', 'lina@opm.om', 'warm', 'Press'],
  ];
  for (const [vn, co, des, em, st, tag] of leads) {
    await pool.execute(
      `INSERT INTO leads (exhibitor_id, visitor_name, company, designation, email, status, tag, source)
       VALUES (1,:vn,:co,:des,:em,:st,:tag,'scan')`,
      { vn, co, des, em, st, tag }).catch(() => {});
  }

  // Confirmed sponsor (Platinum) linked to sponsor@ibiea.com + deliverables
  await pool.execute(
    `INSERT INTO sponsors (id, user_id, company, tier_id, status)
     VALUES (1, :uid, 'Oman National Bank', 'platinum', 'confirmed')
     ON DUPLICATE KEY UPDATE user_id=:uid, status='confirmed'`, { uid: spUser });
  await pool.execute(
    `INSERT INTO sponsors (id, company, tier_id, status) VALUES (2,'Gulf Telecom','title','enquiry'),(3,'Desert Logistics','gold','confirmed')
     ON DUPLICATE KEY UPDATE company=VALUES(company)`);
  const deliverables = [
    ['Website home page logo placement', 'delivered'],
    ['Sponsor showcase listing', 'delivered'],
    ['Event signage & backdrop logo', 'in_progress'],
    ['Printed collateral logo', 'in_progress'],
    ['Speaking slot allocation', 'delivered'],
    ['Social media feature posts', 'delivered'],
    ['Pre-event email inclusion', 'delivered'],
    ['Award category co-branding', 'pending'],
  ];
  // Reset then insert deliverables for sponsor 1
  await pool.execute(`DELETE FROM sponsor_deliverables WHERE sponsor_id=1`);
  for (const [label, status] of deliverables) {
    await pool.execute(
      `INSERT INTO sponsor_deliverables (sponsor_id, label, status) VALUES (1,:label,:status)`,
      { label, status });
  }

  // Payments for finance reports
  const payments = [
    ['PAY-0042', 'exhibitor', 1, 4200, 'cashfree', 'paid'],
    ['PAY-0041', 'sponsor', 1, 18000, 'bank_transfer', 'paid'],
    ['PAY-0040', 'exhibitor', 2, 2100, 'bank_transfer', 'pending_verification'],
    ['PAY-0039', 'registration', 1, 120, 'cashfree', 'paid'],
  ];
  for (const [ref, module, eid, amt, method, status] of payments) {
    await pool.execute(
      `INSERT INTO payments (ref, module, entity_id, amount, currency, method, status)
       VALUES (:ref,:module,:eid,:amt,'OMR',:method,:status)
       ON DUPLICATE KEY UPDATE status=:status`,
      { ref, module, eid, amt, method, status });
  }

  console.log('✅ Seed complete. Demo login: super@ibiea.com / password123 (also ops@, finance@, exhibitor@, sponsor@)');
  await pool.end();
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err.message);
  process.exit(1);
});
