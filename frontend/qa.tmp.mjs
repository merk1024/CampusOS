import { chromium, devices } from '@playwright/test'; import AxeBuilder from '@axe-core/playwright';
const B = 'http://127.0.0.1:4173', PW = 'CampusOS-E2E-Only-2026!';
const roles = { student: ['240141052', ['/dashboard', '/schedule', '/attendance', '/courses', '/grades']], teacher: ['teacher@alatoo.edu.kg', ['/dashboard', '/attendance', '/schedule']], admin: ['admin@alatoo.edu.kg', ['/users', '/schedule', '/security', '/integrations']] };
const combos = [['dark', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }, { theme: 'dark' }], ['kyrgyz', { viewport: { width: 1440, height: 900 } }, { language: 'Kyrgyz' }], ['iphone-se', devices['iPhone SE'], {}], ['tablet', { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }, {}], ['tablet-land', { viewport: { width: 1024, height: 768 } }, {}]];
const b = await chromium.launch(); let issues = 0;
for (const [name, opts, settings] of combos) for (const [role, [login, pages]] of Object.entries(roles)) {
  const p = await (await b.newContext(opts)).newPage(); const errs = [];
  p.on('console', m => { if (m.type() === 'error' && !/401|Unauthorized/.test(m.text())) errs.push(m.text().slice(0, 100)); });
  await p.goto(B + '/'); await p.evaluate(s => localStorage.setItem('lms_app_settings', JSON.stringify(s)), settings); await p.goto(B + '/');
  await p.locator('#campusos-login').fill(login); await p.locator('#campusos-password').fill(PW); await p.locator('button[type="submit"]').click(); await p.waitForTimeout(1500);
  for (const path of pages) {
    await p.goto(B + path); await p.waitForTimeout(1000);
    const axe = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const over = await p.evaluate(() => { const vw = document.documentElement.clientWidth; return [...document.querySelectorAll('main *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > vw + 2 && !e.closest('.att-session-list,.schedule-mobile-tabs,.schedule-grid,.table-wrap,.users-table-wrap,[class*="scroll"]'); }).map(e => e.tagName + '.' + String(e.className).split(' ')[0]).slice(0, 3); });
    const en = name === 'kyrgyz' ? await p.evaluate(() => [...new Set((document.querySelector('main').innerText.match(/\b(Mark|Present|Absent|Late|Excused|Import|Close|unsaved|saved|marked|Attendance rate|Add Class|Inactive|Group schedule|Course filter)\b/g) || []))]) : [];
    const v = axe.violations.map(x => x.id + ':' + x.nodes.length);
    if (v.length || over.length || errs.length || en.length) { issues++; console.log(`!! ${name} ${role} ${path} axe=[${v}] overflow=[${over}] errors=[${errs.splice(0).join(' ; ')}] english=[${en}]`); await p.screenshot({ path: `/tmp/qa/${name}-${role}${path.replace('/', '-')}.png` }); }
  }
}
console.log('issues', issues); await b.close();
