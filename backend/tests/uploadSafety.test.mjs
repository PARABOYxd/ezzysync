import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { appRequire } from './app.mjs';

const r2Service = appRequire('../services/r2Service');

describe('public uploads', () => {
  it('refuses a non-PDF file that claims to be a PDF', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    await expect(r2Service.uploadFile(html, 'page.html', 'application/pdf')).rejects.toMatchObject({ status: 400 });
  });

  it('refuses types other than images and PDFs', async () => {
    await expect(r2Service.uploadFile(Buffer.from('x'), 'a.html', 'text/html')).rejects.toMatchObject({ status: 400 });
  });

  it('saves a real PDF with a .pdf name, whatever it was called', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%fake but well-formed header\n');
    const url = await r2Service.uploadFile(pdf, 'quote.html', 'application/pdf');
    expect(url).toMatch(/\.pdf$/);
    const local = url.split('/uploads/')[1];
    if (local) fs.rmSync(path.join(process.cwd(), 'uploads', local), { force: true });
  });
});
