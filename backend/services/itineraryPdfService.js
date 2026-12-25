const axios = require('axios');
const PDFDocument = require('pdfkit');
const sharp = require('sharp');
const env = require('../config/env');
const { cleanTripName } = require('../utils/tripName');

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
  const safeName = (cleanTripName(tripName) || 'itinerary')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'itinerary';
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

const DEFAULT_BANNER_URL = 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1400&q=80';
const VALID_PDF_SECTION_STYLES = new Set(['list', 'highlight', 'paragraph', 'key_value']);

async function fetchImageForPdf(imageUrl, { asPng = false, maxWidth = 1400 } = {}) {
  const cleanUrl = String(imageUrl || '').trim();
  if (!cleanUrl || /\.svg(\?|$)/i.test(cleanUrl)) return null;
  try {
    const r2Service = require('./r2Service');
    const stored = await Promise.race([
      r2Service.readStoredBuffer(cleanUrl),
      new Promise((resolve) => setTimeout(() => resolve(null), 4500)),
    ]);
    if (!stored?.buffer || stored.buffer.length === 0) return null;

    const transformer = sharp(stored.buffer).resize({ width: maxWidth, withoutEnlargement: true });
    return asPng
      ? await transformer.png().toBuffer()
      : await transformer.jpeg({ quality: 84 }).toBuffer();
  } catch (e) {
    return null;
  }
}

function stripRedundantDayPrefix(title) {
  return cleanPdfText(String(title || '').replace(/^day\s*\d+\s*[:\-–.]*\s*/i, ''));
}

function paintSlateCanvas(doc) {
  doc.save();
  doc.rect(0, 0, doc.page.width, doc.page.height).fill('#f1f5f9');
  doc.restore();
}

function ensurePageSpace(doc, minHeight = 70) {
  if (doc.y + minHeight > doc.page.height - 48) {
    doc.addPage();
    doc.y = 36;
  }
}

function drawRoundedCard(doc, x, y, w, h, { fill = '#ffffff', stroke = '#e2e8f0', radius = 11 } = {}) {
  doc.save();
  doc.roundedRect(x, y, w, h, radius).fillAndStroke(fill, stroke);
  doc.restore();
}

/**
 * Generates a vibrant, web-preview-inspired magazine brochure PDF for a saved
 * quotation including banner cover photo, agency logo, colorful metadata pills,
 * floating price card, 2-column availability card, lavender highlight chips,
 * circle day cards, side-by-side inclusions/exclusions, and custom sections.
 */
async function buildQuotationPdf(quotation, settings = {}) {
  const rawColor = String(settings?.invoiceAccentColor || '#0f766e').trim();
  const brandColor = /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : '#0f766e';
  const companyName = cleanPdfText(settings?.companyName || 'Travel Agency') || 'Travel Agency';

  const bannerSource = String(quotation?.bannerUrl || '').trim() || DEFAULT_BANNER_URL;
  const rawGalleryUrls = Array.isArray(quotation?.galleryUrls)
    ? quotation.galleryUrls.map((u) => String(u || '').trim()).filter(Boolean).slice(0, 4)
    : [];

  const [logoBuffer, bannerBuffer, ...rawGalleryBuffers] = await Promise.all([
    fetchImageForPdf(settings?.companyLogoUrl, { asPng: true, maxWidth: 400 }),
    fetchImageForPdf(bannerSource, { asPng: false, maxWidth: 1300 }),
    ...rawGalleryUrls.map((u) => fetchImageForPdf(u, { asPng: false, maxWidth: 650 })),
  ]);
  const galleryBuffers = rawGalleryBuffers.filter(Boolean);

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Paint subtle soft-slate canvas on page 1 and every future page
      paintSlateCanvas(doc);
      doc.on('pageAdded', () => paintSlateCanvas(doc));

      const leftX = 36;
      const pageW = doc.page.width - leftX * 2; // 523pt wide on A4

      // =========================================================================
      // 1. HERO BANNER PHOTO + SCRIM + LOGO + TRIP TITLE + METADATA PILL TAGS
      // =========================================================================
      const heroH = 224;
      doc.rect(0, 0, doc.page.width, heroH).fill(brandColor);

      if (bannerBuffer) {
        try {
          doc.save();
          doc.rect(0, 0, doc.page.width, heroH).clip();
          doc.image(bannerBuffer, 0, 0, { cover: [doc.page.width, heroH], align: 'center', valign: 'center' });
          doc.restore();
        } catch (e) {}
      }

      // Photo scrim so white typography & colorful pills always read crisply
      doc.save();
      doc.fillOpacity(bannerBuffer ? 0.56 : 0.25);
      doc.rect(0, 0, doc.page.width, heroH).fill('#0f172a');
      doc.fillOpacity(0.28);
      doc.rect(0, heroH - 95, doc.page.width, 95).fill('#020617');
      doc.restore();

      // Top-left logo (clean borderless / no harsh white box) & top-right phone
      if (logoBuffer) {
        try {
          doc.image(logoBuffer, leftX, 16, { fit: [110, 36], align: 'left', valign: 'center' });
        } catch (e) {}
      } else {
        doc.save();
        doc.fillOpacity(0.45);
        doc.roundedRect(leftX, 18, Math.min(200, companyName.length * 6.8 + 24), 24, 7).fill('#000000');
        doc.restore();
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9.5).text(companyName, leftX + 12, 25);
      }

      const topContact = [settings?.phone, settings?.email].map(cleanPdfText).filter(Boolean).slice(0, 2).join('  |  ');
      if (topContact) {
        doc.fillColor('#e2e8f0').font('Helvetica').fontSize(8)
          .text(topContact, leftX + 130, 24, { width: pageW - 130, align: 'right', ellipsis: true });
      }

      // Centered Agency Presents + Trip Title
      doc.fillColor('#e2e8f0').font('Helvetica-Bold').fontSize(8.5)
        .text(`${companyName.toUpperCase()} PRESENTS`, leftX, 66, { width: pageW, align: 'center', characterSpacing: 1.2 });

      const tripTitle = cleanPdfText(quotation?.tripName || 'Custom Travel Itinerary') || 'Custom Travel Itinerary';
      doc.font('Helvetica-Bold').fontSize(20);
      const titleH = doc.heightOfString(tripTitle, { width: pageW - 40, align: 'center' });
      doc.fillColor('#ffffff')
        .text(tripTitle, leftX + 20, 82, { width: pageW - 40, align: 'center' });

      // Prepare Hero Pill Badges
      const days = Array.isArray(quotation?.itineraryDays) ? quotation.itineraryDays : [];
      const nights = days.length > 1 ? days.length - 1 : 0;
      const durationLabel = days.length > 0 ? `${days.length} Days Itinerary` : 'Tour Brochure';
      const depDays = Array.isArray(quotation?.departureDays) ? quotation.departureDays : [];
      const depPillLabel = depDays.length === 7 ? 'Daily Departures' : depDays.length > 0 ? `Every ${depDays.join(', ')}` : null;
      const types = Array.isArray(quotation?.tripTypes) ? quotation.tripTypes : [];

      const heroPills = [
        { label: durationLabel, bg: '#ffffff', text: '#0f172a', dot: brandColor },
      ];
      if (depPillLabel) heroPills.push({ label: cleanPdfText(depPillLabel), bg: '#eff6ff', text: '#1d4ed8', dot: '#3b82f6' });
      if (types.includes('group')) heroPills.push({ label: 'Group Batch', bg: '#f0fdfa', text: '#0f766e', dot: '#14b8a6' });
      if (types.includes('customized')) heroPills.push({ label: 'Customized Tour', bg: '#f5f3ff', text: '#6d28d9', dot: '#8b5cf6' });

      // Centered wrapping Pill Bar under title
      doc.font('Helvetica-Bold').fontSize(8.5);
      const pillGap = 6;
      const pillPadX = 11;
      const dotReserve = 9;
      const measuredHeroPills = heroPills.map((p) => ({
        ...p,
        w: Math.ceil(doc.widthOfString(p.label) + pillPadX * 2 + dotReserve),
      }));

      const heroPillRows = [];
      let curRow = [];
      let curRowW = 0;
      measuredHeroPills.forEach((p) => {
        const nextW = curRow.length ? curRowW + pillGap + p.w : p.w;
        if (nextW > pageW - 20 && curRow.length > 0) {
          heroPillRows.push({ items: curRow, totalW: curRowW });
          curRow = [p];
          curRowW = p.w;
        } else {
          curRow.push(p);
          curRowW = nextW;
        }
      });
      if (curRow.length) heroPillRows.push({ items: curRow, totalW: curRowW });

      let pillRowY = Math.min(82 + titleH + 10, heroH - 58);
      heroPillRows.forEach((row) => {
        let px = leftX + (pageW - row.totalW) / 2;
        row.items.forEach((p) => {
          doc.save();
          doc.roundedRect(px, pillRowY, p.w, 20, 10).fill(p.bg);
          doc.circle(px + 9, pillRowY + 10, 2.5).fill(p.dot);
          doc.fillColor(p.text).font('Helvetica-Bold').fontSize(8.5)
            .text(p.label, px + 15, pillRowY + 6, { lineBreak: false });
          doc.restore();
          px += p.w + pillGap;
        });
        pillRowY += 24;
      });

      // =========================================================================
      // 2. FLOATING PACKAGE PRICE CARD (OVERLAPPING HERO BOTTOM)
      // =========================================================================
      const priceCardY = heroH - 22;
      const priceCardH = 62;
      drawRoundedCard(doc, leftX, priceCardY, pageW, priceCardH, { fill: '#ffffff', stroke: '#cbd5e1', radius: 12 });

      const priceLabel = formatInrForPdf(quotation?.priceQuote) || 'Custom Pricing';
      doc.fillColor('#94a3b8').font('Helvetica-Bold').fontSize(7.5).text('PACKAGE PRICE', leftX + 18, priceCardY + 11);
      doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(20).text(priceLabel, leftX + 18, priceCardY + 23);
      doc.fillColor('#64748b').font('Helvetica').fontSize(8).text('per person, all inclusions applied', leftX + 18, priceCardY + 46);

      const summaryDuration = days.length > 0 ? `${days.length} Days / ${nights} Nights` : 'Custom Brochure';
      const rightSummaryW = 190;
      const rightSummaryX = leftX + pageW - rightSummaryW - 18;
      const validText = quotation?.validUntil ? `Valid until ${cleanPdfText(quotation.validUntil)}` : '';
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9.5)
        .text(summaryDuration, rightSummaryX, priceCardY + (validText ? 18 : 26), { width: rightSummaryW, align: 'right' });
      if (validText) {
        doc.fillColor('#64748b').font('Helvetica').fontSize(8)
          .text(validText, rightSummaryX, priceCardY + 34, { width: rightSummaryW, align: 'right' });
      }

      doc.y = priceCardY + priceCardH + 12;

      // =========================================================================
      // 3. 2-COLUMN SCHEDULE & TOUR AVAILABILITY CARD
      // =========================================================================
      if (depDays.length > 0 || types.length > 0) {
        const availH = 66;
        ensurePageSpace(doc, availH + 12);
        const avY = doc.y;
        drawRoundedCard(doc, leftX, avY, pageW, availH, { radius: 12 });

        const halfW = pageW / 2;
        doc.moveTo(leftX + halfW, avY + 10).lineTo(leftX + halfW, avY + availH - 10).strokeColor('#e2e8f0').lineWidth(0.8).stroke();

        // Left Column: Departure Schedule
        doc.save();
        doc.roundedRect(leftX + 14, avY + 14, 28, 28, 8).fill('#eff6ff');
        doc.circle(leftX + 28, avY + 28, 5).fill('#3b82f6');
        doc.restore();
        doc.fillColor('#94a3b8').font('Helvetica-Bold').fontSize(7).text('DEPARTURE SCHEDULE', leftX + 50, avY + 12);
        doc.fillColor('#1e293b').font('Helvetica-Bold').fontSize(9.5).text(
          depDays.length === 7 ? 'Daily Departures' : depDays.length > 0 ? 'Weekly Departures' : 'Custom Dates',
          leftX + 50,
          avY + 23
        );
        const depBadgeTxt = cleanPdfText(
          depDays.length === 7 ? 'Every Day (Mon - Sun)' : depDays.length > 0 ? `Every ${depDays.join(', ')}` : 'On Request'
        );
        doc.font('Helvetica-Bold').fontSize(8);
        const depBadgeW = Math.min(halfW - 64, doc.widthOfString(depBadgeTxt) + 18);
        doc.save();
        doc.roundedRect(leftX + 50, avY + 39, depBadgeW, 17, 8.5).fillAndStroke('#eff6ff', '#bfdbfe');
        doc.fillColor('#1d4ed8').text(depBadgeTxt, leftX + 59, avY + 44, { width: depBadgeW - 14, lineBreak: false });
        doc.restore();

        // Right Column: Tour Availability
        const rx = leftX + halfW + 14;
        doc.save();
        doc.roundedRect(rx, avY + 14, 28, 28, 8).fill('#f5f3ff');
        doc.circle(rx + 14, avY + 28, 5).fill('#8b5cf6');
        doc.restore();
        doc.fillColor('#94a3b8').font('Helvetica-Bold').fontSize(7).text('TOUR AVAILABILITY', rx + 36, avY + 12);

        let tx = rx + 36;
        doc.font('Helvetica-Bold').fontSize(8);
        if (types.includes('group')) {
          const w = doc.widthOfString('Fixed Group Batch') + 16;
          doc.save();
          doc.roundedRect(tx, avY + 24, w, 17, 8.5).fillAndStroke('#f0fdfa', '#99f6e4');
          doc.fillColor('#0f766e').text('Fixed Group Batch', tx + 8, avY + 29, { lineBreak: false });
          doc.restore();
          tx += w + 5;
        }
        if (types.includes('customized')) {
          const w = doc.widthOfString('Customized Private') + 16;
          doc.save();
          doc.roundedRect(tx, avY + 24, w, 17, 8.5).fillAndStroke('#f5f3ff', '#ddd6fe');
          doc.fillColor('#6d28d9').text('Customized Private', tx + 8, avY + 29, { lineBreak: false });
          doc.restore();
        }
        const availSub = types.includes('group') && types.includes('customized')
          ? 'Group departures & custom private dates'
          : types.includes('group')
            ? 'Fixed group departure batches'
            : types.includes('customized')
              ? '100% private trip on your dates'
              : 'Flexible options available';
        doc.fillColor('#64748b').font('Helvetica').fontSize(7.5).text(availSub, rx + 36, avY + 46, { width: halfW - 56 });

        doc.y = avY + availH + 12;
      }

      // =========================================================================
      // 4. COLORFUL LAVENDER TRIP HIGHLIGHTS PILL CARD
      // =========================================================================
      const highlights = Array.isArray(quotation?.highlights) ? quotation.highlights.map(cleanPdfText).filter(Boolean) : [];
      if (highlights.length > 0) {
        doc.font('Helvetica-Bold').fontSize(8.5);
        const maxChipW = pageW - 36;
        const chipRows = [];
        let cRow = [];
        let cRowW = 0;

        highlights.forEach((h) => {
          const textW = doc.widthOfString(h);
          const chipW = Math.min(maxChipW, Math.ceil(textW + 24));
          const gap = cRow.length > 0 ? 6 : 0;
          if (cRowW + gap + chipW > maxChipW && cRow.length > 0) {
            chipRows.push(cRow);
            cRow = [{ label: h, w: chipW }];
            cRowW = chipW;
          } else {
            cRow.push({ label: h, w: chipW });
            cRowW += gap + chipW;
          }
        });
        if (cRow.length > 0) chipRows.push(cRow);

        const hlH = 38 + chipRows.length * 24 + 6;
        ensurePageSpace(doc, hlH + 12);
        const hlY = doc.y;
        drawRoundedCard(doc, leftX, hlY, pageW, hlH, { radius: 12 });

        doc.fillColor('#7c3aed').font('Helvetica-Bold').fontSize(8.5)
          .text('TRIP HIGHLIGHTS', leftX + 16, hlY + 14, { characterSpacing: 0.7 });

        let cy = hlY + 34;
        chipRows.forEach((row) => {
          let cx = leftX + 16;
          row.forEach((chip) => {
            doc.save();
            doc.roundedRect(cx, cy, chip.w, 19, 9.5).fillAndStroke('#f5f3ff', '#ddd6fe');
            doc.circle(cx + 8, cy + 9.5, 2).fill('#8b5cf6');
            doc.fillColor('#5b21b6').font('Helvetica-Bold').fontSize(8.2)
              .text(chip.label, cx + 14, cy + 5.5, { width: chip.w - 20, lineBreak: false, ellipsis: true });
            doc.restore();
            cx += chip.w + 6;
          });
          cy += 24;
        });

        doc.y = hlY + hlH + 14;
      }

      // =========================================================================
      // 5. CARD-BASED DAY-BY-DAY TIMELINE
      // =========================================================================
      if (days.length > 0) {
        ensurePageSpace(doc, 60);
        doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8.5)
          .text('DETAILED ITINERARY SCHEDULE', leftX + 4, doc.y, { characterSpacing: 0.8 });
        doc.y += 12;

        days.forEach((d, idx) => {
          const dayNum = d.day || idx + 1;
          const cleanTitle = stripRedundantDayPrefix(d.title) || `Day ${dayNum} Plan`;
          const dDesc = cleanPdfText(d.description || '');
          const dStay = cleanPdfText(d.stay || '');
          const dMeals = cleanPdfText(d.meals || '');

          doc.font('Helvetica-Bold').fontSize(10.5);
          const titleH = doc.heightOfString(cleanTitle, { width: pageW - 76 });
          doc.font('Helvetica').fontSize(9);
          const descH = dDesc ? doc.heightOfString(dDesc, { width: pageW - 76, lineGap: 3 }) : 0;

          const dayMetaPills = [];
          if (dStay) dayMetaPills.push({ label: `Stay: ${dStay}`, bg: '#f0fdfa', stroke: '#99f6e4', text: '#0f766e' });
          if (dMeals) dayMetaPills.push({ label: `Meals: ${dMeals}`, bg: '#fffbeb', stroke: '#fde68a', text: '#92400e' });
          const hasMetaPills = dayMetaPills.length > 0;
          const cardH = Math.max(48, 22 + titleH + (descH ? descH + 8 : 0) + (hasMetaPills ? 24 : 0) + 12);

          ensurePageSpace(doc, cardH + 12);
          const cy = doc.y;

          // Subtle vertical timeline guide behind badge
          if (idx < days.length - 1) {
            doc.save();
            doc.moveTo(leftX + 20, cy + 28).lineTo(leftX + 20, cy + cardH + 10)
              .dash(3, { space: 3 }).strokeColor('#cbd5e1').lineWidth(1.2).stroke();
            doc.undash();
            doc.restore();
          }

          drawRoundedCard(doc, leftX, cy, pageW, cardH, { radius: 11 });

          // Branded Circle Day Badge
          doc.save();
          doc.circle(leftX + 22, cy + 24, 13).fill(brandColor);
          doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10)
            .text(String(dayNum), leftX + 9, cy + 19.5, { width: 26, align: 'center', lineBreak: false });
          doc.restore();

          doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(7.5)
            .text(`DAY ${dayNum}`, leftX + 46, cy + 11, { characterSpacing: 0.6 });
          doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10.5)
            .text(cleanTitle, leftX + 46, cy + 21, { width: pageW - 62 });

          if (dDesc) {
            doc.fillColor('#475569').font('Helvetica').fontSize(9)
              .text(dDesc, leftX + 46, cy + 24 + titleH + 4, { width: pageW - 62, lineGap: 3 });
          }

          if (hasMetaPills) {
            let mx = leftX + 46;
            const my = cy + 24 + titleH + (descH ? descH + 10 : 6);
            doc.font('Helvetica-Bold').fontSize(7.8);
            dayMetaPills.forEach((mp) => {
              const mw = Math.min(Math.floor((pageW - 70) / 2), Math.ceil(doc.widthOfString(mp.label) + 18));
              doc.save();
              doc.roundedRect(mx, my, mw, 17, 8.5).fillAndStroke(mp.bg, mp.stroke);
              doc.fillColor(mp.text).text(mp.label, mx + 9, my + 4.5, { width: mw - 14, lineBreak: false, ellipsis: true });
              doc.restore();
              mx += mw + 6;
            });
          }

          doc.y = cy + cardH + 9;
        });

        doc.y += 4;
      }

      // =========================================================================
      // 6. SIDE-BY-SIDE INCLUSIONS & EXCLUSIONS CARDS
      // =========================================================================
      const inclusions = Array.isArray(quotation?.inclusions) ? quotation.inclusions.map(cleanPdfText).filter(Boolean) : [];
      const exclusions = Array.isArray(quotation?.exclusions) ? quotation.exclusions.map(cleanPdfText).filter(Boolean) : [];

      if (inclusions.length > 0 || exclusions.length > 0) {
        const twoCol = inclusions.length > 0 && exclusions.length > 0;
        const colGap = 12;
        const colW = twoCol ? (pageW - colGap) / 2 : pageW;
        const itemTextW = colW - 36;

        doc.font('Helvetica').fontSize(8.8);
        const measureListH = (list) =>
          38 + list.reduce((sum, item) => sum + doc.heightOfString(item, { width: itemTextW, lineGap: 2 }) + 6, 0) + 8;

        const incH = inclusions.length > 0 ? measureListH(inclusions) : 0;
        const excH = exclusions.length > 0 ? measureListH(exclusions) : 0;
        const cardH = Math.max(incH, excH);

        ensurePageSpace(doc, cardH + 14);
        const rowY = doc.y;

        const drawIncExcCard = (x, list, isInc) => {
          drawRoundedCard(doc, x, rowY, colW, cardH, { radius: 12 });
          doc.save();
          doc.roundedRect(x, rowY, colW, 28, 12).clip();
          doc.rect(x, rowY, colW, 28).fill(isInc ? '#ecfdf5' : '#fff1f2');
          doc.restore();
          doc.fillColor(isInc ? '#047857' : '#be123c').font('Helvetica-Bold').fontSize(8.5)
            .text(isInc ? "WHAT'S INCLUDED" : "WHAT'S NOT INCLUDED", x + 14, rowY + 10, { characterSpacing: 0.6 });

          let iy = rowY + 38;
          list.forEach((txt) => {
            doc.fillColor(isInc ? '#10b981' : '#f43f5e').font('Helvetica-Bold').fontSize(9.5)
              .text(isInc ? '+' : 'x', x + 14, iy - 0.5, { lineBreak: false });
            doc.fillColor('#334155').font('Helvetica').fontSize(8.8)
              .text(txt, x + 26, iy, { width: itemTextW, lineGap: 2 });
            iy += doc.heightOfString(txt, { width: itemTextW, lineGap: 2 }) + 6;
          });
        };

        if (twoCol) {
          drawIncExcCard(leftX, inclusions, true);
          drawIncExcCard(leftX + colW + colGap, exclusions, false);
        } else if (inclusions.length > 0) {
          drawIncExcCard(leftX, inclusions, true);
        } else {
          drawIncExcCard(leftX, exclusions, false);
        }

        doc.y = rowY + cardH + 12;
      }

      // =========================================================================
      // 7. PICKUP OPTIONS CARD
      // =========================================================================
      const pickups = Array.isArray(quotation?.pickupOptions)
        ? quotation.pickupOptions.filter((opt) => cleanPdfText(opt?.location || opt?.name || ''))
        : [];
      if (pickups.length > 0) {
        const cardH = 38 + pickups.length * 24 + 6;
        ensurePageSpace(doc, cardH + 12);
        const py = doc.y;
        drawRoundedCard(doc, leftX, py, pageW, cardH, { radius: 12 });

        doc.fillColor('#1d4ed8').font('Helvetica-Bold').fontSize(8.5)
          .text('PICKUP OPTIONS & PRICING', leftX + 16, py + 14, { characterSpacing: 0.7 });

        let ry = py + 36;
        pickups.forEach((opt, i) => {
          const loc = cleanPdfText(opt?.location || opt?.name || '');
          const pStr = formatInrForPdf(opt?.price) || 'Included';
          doc.fillColor('#334155').font('Helvetica').fontSize(9)
            .text(loc, leftX + 16, ry, { width: pageW - 140 });
          doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(9.5)
            .text(pStr, leftX + pageW - 125, ry, { width: 109, align: 'right' });
          if (i < pickups.length - 1) {
            doc.moveTo(leftX + 16, ry + 17).lineTo(leftX + pageW - 16, ry + 17).strokeColor('#f1f5f9').lineWidth(0.7).stroke();
          }
          ry += 24;
        });

        doc.y = py + cardH + 12;
      }

      // =========================================================================
      // 7B. TRIP PHOTO GALLERY (ONLY WHEN ADDED)
      // =========================================================================
      if (galleryBuffers.length > 0) {
        const thumbH = 76;
        const cardH = 38 + thumbH + 14;
        ensurePageSpace(doc, cardH + 12);
        const gy = doc.y;
        drawRoundedCard(doc, leftX, gy, pageW, cardH, { radius: 12 });

        doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(8.5)
          .text('TRIP GALLERY', leftX + 16, gy + 14, { characterSpacing: 0.7 });

        const gap = 8;
        const cols = galleryBuffers.length;
        const thumbW = Math.floor((pageW - 32 - gap * (cols - 1)) / cols);
        let gx = leftX + 16;
        const ty = gy + 34;

        galleryBuffers.forEach((gBuf) => {
          try {
            doc.save();
            doc.roundedRect(gx, ty, thumbW, thumbH, 7).clip();
            doc.image(gBuf, gx, ty, { cover: [thumbW, thumbH], align: 'center', valign: 'center' });
            doc.restore();
          } catch (e) {}
          gx += thumbW + gap;
        });

        doc.y = gy + cardH + 12;
      }

      // =========================================================================
      // 8. CUSTOM SECTIONS (KEY-VALUE, HIGHLIGHT BOX, BULLET LIST, PARAGRAPH)
      // =========================================================================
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

        if (style === 'highlight') {
          const contentStr = items.length > 0 ? items.map((it) => `-  ${it}`).join('\n') : bodyText;
          doc.font('Helvetica').fontSize(9);
          const textH = doc.heightOfString(contentStr || '-', { width: pageW - 36, lineGap: 3 });
          const boxH = Math.max(46, textH + (sTitle ? 36 : 20));
          ensurePageSpace(doc, boxH + 12);

          const boxY = doc.y;
          drawRoundedCard(doc, leftX, boxY, pageW, boxH, { fill: '#fffbeb', stroke: '#fde68a', radius: 11 });
          doc.rect(leftX, boxY + 4, 4, boxH - 8).fill('#d97706');
          let innerY = boxY + 12;
          if (sTitle) {
            doc.fillColor('#92400e').font('Helvetica-Bold').fontSize(9.5)
              .text(sTitle.toUpperCase(), leftX + 16, innerY, { width: pageW - 32, characterSpacing: 0.6 });
            innerY = doc.y + 4;
          }
          if (contentStr) {
            doc.fillColor('#78350f').font('Helvetica').fontSize(9)
              .text(contentStr, leftX + 16, innerY, { width: pageW - 36, lineGap: 3 });
          }
          doc.y = boxY + boxH + 12;
        } else if (style === 'key_value') {
          const kvRows = pairs.length > 0
            ? pairs
            : items.map((line) => {
                const sep = line.indexOf(':');
                return sep > 0 ? { label: line.slice(0, sep).trim(), value: line.slice(sep + 1).trim() } : { label: line, value: '' };
              });
          const cardH = (sTitle ? 36 : 16) + kvRows.length * 24 + 6;
          ensurePageSpace(doc, cardH + 12);
          const cy = doc.y;
          drawRoundedCard(doc, leftX, cy, pageW, cardH, { radius: 12 });

          let ry = cy + 14;
          if (sTitle) {
            doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(8.5)
              .text(sTitle.toUpperCase(), leftX + 16, ry, { characterSpacing: 0.7 });
            ry += 22;
          }
          kvRows.forEach((row, i) => {
            doc.fillColor('#475569').font('Helvetica').fontSize(9)
              .text(row.label || '-', leftX + 16, ry, { width: Math.floor(pageW * 0.46) });
            doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9)
              .text(row.value || '-', leftX + Math.floor(pageW * 0.50), ry, { width: Math.floor(pageW * 0.47) - 16, align: 'right' });
            if (i < kvRows.length - 1) {
              doc.moveTo(leftX + 16, ry + 17).lineTo(leftX + pageW - 16, ry + 17).strokeColor('#f1f5f9').lineWidth(0.7).stroke();
            }
            ry += 24;
          });
          doc.y = cy + cardH + 12;
        } else if (style === 'paragraph') {
          doc.font('Helvetica').fontSize(9);
          const textH = bodyText ? doc.heightOfString(bodyText, { width: pageW - 32, lineGap: 3 }) : 0;
          const cardH = (sTitle ? 36 : 16) + textH + 12;
          ensurePageSpace(doc, cardH + 12);
          const cy = doc.y;
          drawRoundedCard(doc, leftX, cy, pageW, cardH, { radius: 12 });

          let ry = cy + 14;
          if (sTitle) {
            doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(8.5)
              .text(sTitle.toUpperCase(), leftX + 16, ry, { characterSpacing: 0.7 });
            ry += 20;
          }
          if (bodyText) {
            doc.fillColor('#334155').font('Helvetica').fontSize(9)
              .text(bodyText, leftX + 16, ry, { width: pageW - 32, lineGap: 3 });
          }
          doc.y = cy + cardH + 12;
        } else {
          const listRows = items.length > 0 ? items : bodyText.split('\n').map(cleanPdfText).filter(Boolean);
          doc.font('Helvetica').fontSize(9);
          const rowsH = listRows.reduce((sum, l) => sum + doc.heightOfString(l, { width: pageW - 44, lineGap: 2.5 }) + 6, 0);
          const cardH = (sTitle ? 36 : 16) + rowsH + 10;
          ensurePageSpace(doc, cardH + 12);
          const cy = doc.y;
          drawRoundedCard(doc, leftX, cy, pageW, cardH, { radius: 12 });

          let ry = cy + 14;
          if (sTitle) {
            doc.fillColor(brandColor).font('Helvetica-Bold').fontSize(8.5)
              .text(sTitle.toUpperCase(), leftX + 16, ry, { characterSpacing: 0.7 });
            ry += 20;
          }
          listRows.forEach((line) => {
            doc.save();
            doc.circle(leftX + 19, ry + 4.5, 2).fill(brandColor);
            doc.restore();
            doc.fillColor('#334155').font('Helvetica').fontSize(9)
              .text(line, leftX + 28, ry, { width: pageW - 44, lineGap: 2.5 });
            ry += doc.heightOfString(line, { width: pageW - 44, lineGap: 2.5 }) + 6;
          });
          doc.y = cy + cardH + 12;
        }
      });

      // =========================================================================
      // 9. FOOTER
      // =========================================================================
      ensurePageSpace(doc, 32);
      const footerLine = cleanPdfText(settings?.invoiceFooter || `${companyName}  |  Prepared via EzzySync`);
      doc.fillColor('#94a3b8').font('Helvetica').fontSize(8)
        .text(footerLine, leftX, doc.y + 4, { align: 'center', width: pageW });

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
