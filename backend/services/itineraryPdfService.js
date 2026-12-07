const axios = require('axios');
const PDFDocument = require('pdfkit');
const env = require('../config/env');

async function fetchPlaceholderImage(isLandscape = true) {
  try {
    const width = isLandscape ? 800 : 400;
    const height = isLandscape ? 400 : 400;
    const imgRes = await axios.get(`https://picsum.photos/${width}/${height}?blur=1`, { responseType: 'arraybuffer', timeout: 5000 });
    return Buffer.from(imgRes.data, 'binary');
  } catch (e) {
    return null;
  }
}

async function fetchUnsplashImage(keyword, isLandscape = true) {
  if (!env.unsplashAccessKey) {
    return fetchPlaceholderImage(isLandscape);
  }
  try {
    const orientation = isLandscape ? 'landscape' : 'squarish';
    // Use Unsplash API
    const res = await axios.get(`https://api.unsplash.com/photos/random?query=${encodeURIComponent(keyword)}&orientation=${orientation}&client_id=${env.unsplashAccessKey}`);
    const imgUrl = res.data.urls.regular;
    const imgRes = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 8000 });
    return Buffer.from(imgRes.data, 'binary');
  } catch (err) {
    return fetchPlaceholderImage(isLandscape);
  }
}

/** Two landscape cover images for the premium template header. Resolves to an
 * empty array on failure so the PDF still renders without them. */
async function fetchCoverImages(tripName, { onError } = {}) {
  try {
    const p1 = fetchUnsplashImage(tripName + ' landscape travel', true);
    const p2 = fetchUnsplashImage(tripName + ' nature travel', true);
    return await Promise.all([p1, p2]);
  } catch (err) {
    if (onError) onError(err);
    return [];
  }
}

/** Parses one "Day N" block of the strict time-based itinerary format into
 * schedule rows, degrading to looser bullet parsing and finally to a single
 * placeholder row when the model ignored the format. */
function parseDayScheduleItems(block) {
  const items = [];
  const itemRegex = /-\s*(\d{2}:\d{2}\s*[AP]M\s*-\s*\d{2}:\d{2}\s*[AP]M):\s*(.+)/gi;
  let match;
  while ((match = itemRegex.exec(block)) !== null) {
    items.push({ time: match[1], activity: match[2] });
  }

  // Fallback parsing if the strict format wasn't followed
  if (items.length === 0) {
    const lines = block.split('\n');
    for (const line of lines) {
      if (line.trim().startsWith('-')) {
        items.push({ time: 'Scheduled Activity', activity: line.replace(/^- /, '').trim() });
      }
    }
  }
  if (items.length === 0) {
    items.push({ time: 'All Day', activity: 'Explore and enjoy the destination at your leisure.' });
  }
  return items;
}

function renderPremiumItinerary(doc, { tripName, itineraryText, coverImages, primaryColor }) {
  // Template 1 Header
  doc.fillColor(primaryColor).font('Helvetica-Bold').fontSize(45).text('TRAVEL', 50, 70);
  doc.text('ITINERARY', 50, 115);

  // Top right overlapping images
  if (coverImages[0]) {
    doc.save();
    doc.roundedRect(300, 50, 130, 110, 15).clip();
    doc.image(coverImages[0], 300, 50, { width: 130, height: 110, fit: [130, 110] });
    doc.restore();
  }
  if (coverImages[1]) {
    doc.save();
    doc.roundedRect(400, 120, 130, 110, 15).clip();
    doc.image(coverImages[1], 400, 120, { width: 130, height: 110, fit: [130, 110] });
    doc.restore();
  }

  doc.y = 260;

  // Parse Timeline blocks
  const dayBlocks = itineraryText.split(/(?=Day \d+)/i).filter(b => b.trim().startsWith('Day '));

  dayBlocks.forEach((block, index) => {
    const items = parseDayScheduleItems(block);

    const rowsNeeded = Math.ceil(items.length / 2);
    const blockHeight = 40 + (rowsNeeded * 45);

    if (doc.y + blockHeight > 780) {
      doc.addPage();
      doc.y = 50;
    }

    const currentY = doc.y;

    // Draw Rounded Block
    doc.roundedRect(70, currentY, 470, blockHeight, 15).fill(primaryColor);

    // Draw Circle Badge (D-1)
    doc.circle(70, currentY + 40, 28).fill('white');
    doc.lineWidth(3).strokeColor(primaryColor).circle(70, currentY + 40, 28).stroke();
    doc.font('Helvetica-Bold').fontSize(20).fillColor(primaryColor).text(`D-${index + 1}`, 45, currentY + 33, { align: 'center', width: 50 });

    // Draw Schedule Items in 2 Columns
    let col1X = 110;
    let col2X = 330;
    let startY = currentY + 20;

    items.forEach((item, i) => {
      const isCol1 = i % 2 === 0;
      const rowIdx = Math.floor(i / 2);
      const xPos = isCol1 ? col1X : col2X;
      const yPos = startY + (rowIdx * 45);

      doc.font('Helvetica-Bold').fontSize(11).fillColor('white').text(item.time, xPos, yPos);
      doc.font('Helvetica').fontSize(9).fillColor('#e2e8f0').text(item.activity, xPos, yPos + 15, { width: 200, height: 25, lineBreak: true });
    });

    // Move to next day
    doc.y = currentY + blockHeight + 30;
  });

  doc.moveDown(1);
  doc.font('Helvetica-Oblique').fontSize(9).fillColor('#a0aec0').text('Powered by EzzySync AI | Premium Experience', 50, doc.y, { align: 'center', width: 495 });
}

function renderStandardItinerary(doc, { tripName, itineraryText, primaryColor, darkColor, secondaryColor }) {
  // Standard Free Header
  doc.fillColor(primaryColor).font('Helvetica-Bold').fontSize(22).text('EzzySync Travel Itinerary', 50, 50);
  doc.fillColor(secondaryColor).font('Helvetica').fontSize(10).text(`Trip: ${tripName}`, 50, 78);
  doc.fillColor(secondaryColor).fontSize(9).text(`Generated Date: ${new Date().toLocaleDateString('en-IN')}`, 50, 92);
  doc.moveTo(50, 110).lineTo(545, 110).strokeColor('#e5e7eb').lineWidth(1).stroke();
  doc.x = 50;
  doc.y = 130;

  const lines = itineraryText.split('\n');
  for (const line of lines) {
    const cleanLine = line.replace(/\*\*/g, '').replace(/[^\x00-\x7F]/g, '').trim();

    if (line.startsWith('# ')) {
      doc.moveDown(1);
      doc.font('Helvetica-Bold').fontSize(18).fillColor(primaryColor).text(cleanLine, { lineGap: 6 });
      doc.moveDown(0.5);
    } else if (line.startsWith('## ')) {
      doc.moveDown(1);
      doc.font('Helvetica-Bold').fontSize(14).fillColor(darkColor).text(cleanLine, { lineGap: 5 });
      doc.moveDown(0.4);
    } else if (line.startsWith('### ')) {
      doc.moveDown(0.6);
      doc.font('Helvetica-Bold').fontSize(11).fillColor(darkColor).text(cleanLine, { lineGap: 4 });
      doc.moveDown(0.3);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      const bulletContent = cleanLine.replace(/^[-*]\s*/, '');
      doc.font('Helvetica').fontSize(10).fillColor(secondaryColor).text(`•  ${bulletContent}`, { indent: 12, lineGap: 4 });
    } else if (line.trim() === '') {
      doc.moveDown(0.4);
    } else {
      doc.font('Helvetica').fontSize(10).fillColor(secondaryColor).text(cleanLine, { lineGap: 4 });
    }
  }
}

/** Renders the itinerary PDF and resolves the finished buffer. Premium tenants
 * get the image-led timeline template, free tenants the plain markdown one. */
function buildItineraryPdf({ tripName, itineraryText, isPremium, coverImages = [] }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const primaryColor = isPremium ? '#437370' : '#0f766e'; // Dark teal from Template 1
      const darkColor = '#111827';
      const secondaryColor = '#4b5563';

      if (isPremium) {
        renderPremiumItinerary(doc, { tripName, itineraryText, coverImages, primaryColor });
      } else {
        renderStandardItinerary(doc, { tripName, itineraryText, primaryColor, darkColor, secondaryColor });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function itineraryFileName(tripName) {
  const safeName = tripName.toLowerCase().replace(/[^a-z0-9]/g, '-');
  return `Itinerary-${safeName}.pdf`;
}

/**
 * The quick one-page PDF the WhatsApp composer attaches when an agent shares
 * typed itinerary text mid-chat - deliberately simpler than buildItineraryPdf
 * above (no premium/cover-image template, just a plain title + day blocks),
 * since it has to render in one turn of a live conversation, not a
 * downloadable trip document. Moved out of whatsappWebController verbatim.
 */
function buildSimpleWhatsappItineraryPdf({ tripName, itineraryText }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fillColor('#0f766e').font('Helvetica-Bold').fontSize(22).text('JourneyFlow Travel Itinerary', 50, 50);
      doc.fillColor('#4b5563').font('Helvetica').fontSize(11).text(`Trip: ${tripName}`, 50, 78);
      doc.fillColor('#6b7280').fontSize(9).text(`Generated Date: ${new Date().toLocaleDateString('en-IN')}`, 50, 94);
      doc.moveTo(50, 110).lineTo(545, 110).strokeColor('#e5e7eb').lineWidth(1).stroke();

      doc.x = 50;
      doc.y = 130;

      const lines = itineraryText.split('\n');
      for (const line of lines) {
        const cleanLine = line.replace(/\*\*/g, '').replace(/[^\x00-\x7F]/g, '').trim();
        if (line.startsWith('# ')) {
          doc.moveDown(1);
          doc.font('Helvetica-Bold').fontSize(16).fillColor('#0f766e').text(cleanLine, { lineGap: 6 });
        } else if (line.startsWith('## ') || line.startsWith('Day ')) {
          doc.moveDown(0.8);
          doc.font('Helvetica-Bold').fontSize(13).fillColor('#111827').text(cleanLine, { lineGap: 5 });
        } else if (line.startsWith('- ') || line.startsWith('* ')) {
          doc.font('Helvetica').fontSize(10).fillColor('#374151').text(`•  ${cleanLine.replace(/^[-*]\s*/, '')}`, { indent: 12, lineGap: 4 });
        } else if (line.trim() === '') {
          doc.moveDown(0.3);
        } else {
          doc.font('Helvetica').fontSize(10).fillColor('#374151').text(cleanLine, { lineGap: 4 });
        }
      }
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function cleanPdfText(val) {
  return String(val ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '')
    .trim();
}

function formatInrForPdf(amount) {
  const n = Number(amount || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `Rs. ${n.toLocaleString('en-IN')}`;
}

async function fetchLogoBufferSafe(logoUrl) {
  const cleanUrl = String(logoUrl || '').trim();
  if (!cleanUrl || /\.svg(\?|$)/i.test(cleanUrl)) return null;
  try {
    const r2Service = require('./r2Service');
    const stored = await Promise.race([
      r2Service.readStoredBuffer(cleanUrl),
      new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (stored?.buffer && stored.buffer.length > 0 && /image\/(png|jpe?g|webp)/i.test(stored.contentType || '')) {
      // PDFKit supports PNG/JPEG directly (skip WebP unless JPEG/PNG)
      if (/image\/(png|jpe?g)/i.test(stored.contentType)) {
        return stored.buffer;
      }
    }
  } catch (e) {}
  return null;
}

function ensurePageSpace(doc, minHeight = 70) {
  if (doc.y + minHeight > doc.page.height - 60) {
    doc.addPage();
    doc.y = 48;
  }
}

const VALID_PDF_SECTION_STYLES = new Set(['list', 'highlight', 'paragraph', 'key_value']);

/**
 * Generates a structured, agency-branded PDF for a saved quotation / itinerary
 * including schedule badges, day-by-day timeline, pickups, inclusions,
 * exclusions, and custom sections (Cancellation Policy, notes, highlights).
 */
async function buildQuotationPdf(quotation, settings = {}) {
  const rawColor = String(settings?.invoiceAccentColor || '#0f766e').trim();
  const brandColor = /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : '#0f766e';
  const companyName = cleanPdfText(settings?.companyName || 'Travel Agency') || 'Travel Agency';
  const logoBuffer = await fetchLogoBufferSafe(settings?.companyLogoUrl);

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 48 });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageW = doc.page.width - 96; // 48px margins both sides
      const leftX = 48;

      // Top Branded Banner Bar
      doc.rect(0, 0, doc.page.width, 108).fill(brandColor);

      let titleLeft = leftX;
      if (logoBuffer) {
        try {
          doc.save();
          doc.roundedRect(leftX, 24, 58, 58, 8).fill('#ffffff');
          doc.image(logoBuffer, leftX + 4, 28, { fit: [50, 50], align: 'center', valign: 'center' });
          doc.restore();
          titleLeft = leftX + 72;
        } catch (e) {
          titleLeft = leftX;
        }
      }

      doc.fillColor('#ffffff').font('Helvetica').fontSize(9.5)
        .text(companyName.toUpperCase(), titleLeft, 24, { width: doc.page.width - titleLeft - 48 });

      const tripTitle = cleanPdfText(quotation?.tripName || 'Custom Travel Itinerary') || 'Custom Travel Itinerary';
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(19)
        .text(tripTitle, titleLeft, 41, { width: doc.page.width - titleLeft - 48, height: 48, ellipsis: true });

      const contactBits = [settings?.phone, settings?.email, settings?.address].map(cleanPdfText).filter(Boolean);
      if (contactBits.length > 0) {
        doc.fillColor('#e2e8f0').font('Helvetica').fontSize(8.5)
          .text(contactBits.join('  |  '), titleLeft, 88, { width: doc.page.width - titleLeft - 48, ellipsis: true });
      }

      doc.y = 124;

      // Summary Box (Price, Duration, Departures, Formats)
      const days = Array.isArray(quotation?.itineraryDays) ? quotation.itineraryDays : [];
      const nights = days.length > 1 ? days.length - 1 : 0;
      const durationLabel = days.length > 0 ? `${days.length} Days / ${nights} Nights` : 'Itinerary Brochure';
      const depDays = Array.isArray(quotation?.departureDays) ? quotation.departureDays : [];
      const depLabel = depDays.length === 7 ? 'Daily Departures' : depDays.length > 0 ? `Every ${depDays.join(', ')}` : 'Custom Dates';
      const types = Array.isArray(quotation?.tripTypes) ? quotation.tripTypes : [];
      const typeLabel = types.length > 0
        ? types.map((t) => (t === 'group' ? 'Fixed Group Batch' : t === 'customized' ? 'Customized Private' : t)).join(' & ')
        : 'Customized & Group';
      const priceLabel = formatInrForPdf(quotation?.priceQuote) || 'Price on Request';

      doc.roundedRect(leftX, doc.y, pageW, 56, 8).fillAndStroke('#f8fafc', '#e2e8f0');
      const cardY = doc.y;
      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(8).text('PACKAGE PRICE', leftX + 14, cardY + 10);
      doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(15).text(priceLabel, leftX + 14, cardY + 22);
      doc.fillColor('#64748b').font('Helvetica').fontSize(8).text('per person', leftX + 14, cardY + 40);

      const rightColX = leftX + 210;
      doc.fillColor('#1e293b').font('Helvetica-Bold').fontSize(9.5)
        .text(`${durationLabel}   |   ${depLabel}`, rightColX, cardY + 14, { width: pageW - 224 });
      doc.fillColor('#475569').font('Helvetica').fontSize(9)
        .text(`Tour Format: ${cleanPdfText(typeLabel)}`, rightColX, cardY + 32, { width: pageW - 224 });

      doc.y = cardY + 72;

      const drawSectionTitle = (heading) => {
        ensurePageSpace(doc, 45);
        doc.moveDown(0.3);
        doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(12).text(cleanPdfText(heading).toUpperCase(), leftX);
        doc.moveTo(leftX, doc.y + 2).lineTo(leftX + pageW, doc.y + 2).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
        doc.y += 8;
      };

      // Highlights
      const highlights = Array.isArray(quotation?.highlights) ? quotation.highlights.map(cleanPdfText).filter(Boolean) : [];
      if (highlights.length > 0) {
        drawSectionTitle('Trip Highlights');
        highlights.forEach((h) => {
          ensurePageSpace(doc, 20);
          doc.fillColor('#334155').font('Helvetica').fontSize(9.5).text(`-  ${h}`, leftX + 8, doc.y, { width: pageW - 12, lineGap: 3 });
        });
        doc.moveDown(0.5);
      }

      // Day-by-Day Schedule
      if (days.length > 0) {
        drawSectionTitle('Detailed Day-by-Day Itinerary');
        days.forEach((d, idx) => {
          ensurePageSpace(doc, 55);
          const dayNum = d.day || idx + 1;
          const dTitle = cleanPdfText(d.title || `Day ${dayNum} Plan`);
          const dDesc = cleanPdfText(d.description || '');

          doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(10.5)
            .text(`Day ${dayNum}: ${dTitle}`, leftX + 4, doc.y, { width: pageW - 8 });
          if (dDesc) {
            doc.moveDown(0.15);
            doc.fillColor('#475569').font('Helvetica').fontSize(9.5)
              .text(dDesc, leftX + 12, doc.y, { width: pageW - 16, lineGap: 3.5 });
          }
          doc.moveDown(0.5);
        });
      }

      // Pickup Options
      const pickups = Array.isArray(quotation?.pickupOptions) ? quotation.pickupOptions : [];
      if (pickups.length > 0) {
        drawSectionTitle('Pickup Options & Pricing');
        pickups.forEach((opt) => {
          const loc = cleanPdfText(opt?.location || opt?.name || '');
          if (!loc) return;
          ensurePageSpace(doc, 20);
          const pStr = formatInrForPdf(opt?.price) || 'Included';
          const rowY = doc.y;
          doc.fillColor('#334155').font('Helvetica').fontSize(9.5).text(`-  ${loc}`, leftX + 8, rowY, { width: pageW - 130 });
          doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(9.5).text(pStr, leftX + pageW - 115, rowY, { width: 110, align: 'right' });
          doc.y = rowY + 16;
        });
        doc.moveDown(0.4);
      }

      // Inclusions & Exclusions
      const inclusions = Array.isArray(quotation?.inclusions) ? quotation.inclusions.map(cleanPdfText).filter(Boolean) : [];
      if (inclusions.length > 0) {
        drawSectionTitle("What's Included");
        inclusions.forEach((inc) => {
          ensurePageSpace(doc, 18);
          doc.fillColor('#1e293b').font('Helvetica').fontSize(9.5).text(`+  ${inc}`, leftX + 8, doc.y, { width: pageW - 12, lineGap: 3 });
        });
        doc.moveDown(0.4);
      }

      const exclusions = Array.isArray(quotation?.exclusions) ? quotation.exclusions.map(cleanPdfText).filter(Boolean) : [];
      if (exclusions.length > 0) {
        drawSectionTitle("What's Not Included");
        exclusions.forEach((exc) => {
          ensurePageSpace(doc, 18);
          doc.fillColor('#475569').font('Helvetica').fontSize(9.5).text(`x  ${exc}`, leftX + 8, doc.y, { width: pageW - 12, lineGap: 3 });
        });
        doc.moveDown(0.4);
      }

      // Custom Sections (Policies, Key-Value Info, Highlights Box, Notes)
      const customSections = Array.isArray(quotation?.customSections) ? quotation.customSections : [];
      customSections.forEach((sec) => {
        const sTitle = cleanPdfText(sec?.title);
        const style = VALID_PDF_SECTION_STYLES.has(sec?.style) ? sec.style : 'list';
        const items = Array.isArray(sec?.items) ? sec.items.map(cleanPdfText).filter(Boolean) : [];
        const pairs = Array.isArray(sec?.pairs)
          ? sec.pairs.map((p) => ({ label: cleanPdfText(p?.label), value: cleanPdfText(p?.value) })).filter((p) => p.label || p.value)
          : [];
        const bodyText = cleanPdfText(sec?.text || '');
        if (!sTitle && items.length === 0 && pairs.length === 0 && !bodyText) return;

        if (style === 'key_value') {
          if (sTitle) drawSectionTitle(sTitle);
          const kvRows = pairs.length > 0
            ? pairs
            : items.map((line) => {
                const sep = line.indexOf(':');
                return sep > 0 ? { label: line.slice(0, sep).trim(), value: line.slice(sep + 1).trim() } : { label: line, value: '' };
              });
          kvRows.forEach((row) => {
            ensurePageSpace(doc, 22);
            const rowY = doc.y;
            doc.fillColor('#475569').font('Helvetica').fontSize(9.5)
              .text(row.label || '-', leftX + 8, rowY, { width: Math.floor(pageW * 0.48) });
            doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9.5)
              .text(row.value || '-', leftX + Math.floor(pageW * 0.52), rowY, { width: Math.floor(pageW * 0.46), align: 'right' });
            const endY = Math.max(doc.y, rowY + 14) + 3;
            doc.moveTo(leftX + 8, endY).lineTo(leftX + pageW - 4, endY).strokeColor('#f1f5f9').lineWidth(0.6).stroke();
            doc.y = endY + 5;
          });
          doc.moveDown(0.3);
        } else if (style === 'highlight') {
          const contentStr = items.length > 0 ? items.map((it) => `-  ${it}`).join('\n') : bodyText;
          doc.font('Helvetica').fontSize(9.5);
          const textH = doc.heightOfString(contentStr || '-', { width: pageW - 28, lineGap: 3 });
          const boxH = Math.max(44, textH + (sTitle ? 34 : 18));
          ensurePageSpace(doc, boxH + 12);

          const boxY = doc.y + 4;
          doc.roundedRect(leftX, boxY, pageW, boxH, 7).fillAndStroke('#fffbeb', '#fde68a');
          doc.rect(leftX, boxY, 4, boxH).fill('#d97706');
          let innerY = boxY + 10;
          if (sTitle) {
            doc.fillColor('#92400e').font('Helvetica-Bold').fontSize(10.5)
              .text(sTitle, leftX + 14, innerY, { width: pageW - 24 });
            innerY = doc.y + 4;
          }
          if (contentStr) {
            doc.fillColor('#78350f').font('Helvetica').fontSize(9.5)
              .text(contentStr, leftX + 14, innerY, { width: pageW - 28, lineGap: 3 });
          }
          doc.y = boxY + boxH + 10;
        } else if (style === 'paragraph') {
          if (sTitle) drawSectionTitle(sTitle);
          if (bodyText) {
            ensurePageSpace(doc, 30);
            doc.fillColor('#334155').font('Helvetica').fontSize(9.5)
              .text(bodyText, leftX + 4, doc.y, { width: pageW - 8, lineGap: 3.5 });
            doc.moveDown(0.5);
          }
        } else {
          if (sTitle) drawSectionTitle(sTitle);
          const listRows = items.length > 0 ? items : bodyText.split('\n').map(cleanPdfText).filter(Boolean);
          listRows.forEach((line) => {
            ensurePageSpace(doc, 18);
            doc.fillColor('#334155').font('Helvetica').fontSize(9.5)
              .text(`-  ${line}`, leftX + 8, doc.y, { width: pageW - 12, lineGap: 3 });
          });
          doc.moveDown(0.4);
        }
      });

      // Closing Footer
      ensurePageSpace(doc, 40);
      doc.moveDown(0.8);
      const footerLine = cleanPdfText(settings?.invoiceFooter || `Prepared by ${companyName}`);
      doc.fillColor('#94a3b8').font('Helvetica-Oblique').fontSize(8.5)
        .text(footerLine, leftX, doc.y, { align: 'center', width: pageW });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  fetchCoverImages,
  buildItineraryPdf,
  buildQuotationPdf,
  itineraryFileName,
  buildSimpleWhatsappItineraryPdf,
};
