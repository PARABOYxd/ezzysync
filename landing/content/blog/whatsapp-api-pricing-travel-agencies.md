---
title: WhatsApp Business API Pricing for Travel Agencies: What Changed in October 2026 and How to Keep Costs Low
metaTitle: WhatsApp API Pricing for Travel Agencies (2026 Update)
metaDescription: Meta now charges for WhatsApp service replies. What changed on 1 October 2026, what it means for a travel agency, two deadlines and how to keep costs low.
keyword: whatsapp business api pricing for travel agencies
category: WhatsApp
excerpt: Service replies on the WhatsApp Business Platform are no longer free beyond a monthly allowance. What changed, how to count your agency's messages, and what to check before 1 January 2027.
image: /images/blog/whatsapp-api-pricing-cover.jpg
date: 2026-12-17
---

If your travel agency replies to clients through the official WhatsApp Business Platform (the Cloud API), your bill works differently since 1 October 2026. Ordinary replies inside the 24-hour customer service window used to be free. Now they are charged per delivered message after a monthly free allowance. For an agency where every booking involves dozens of messages, that is worth understanding properly.

This guide explains **WhatsApp Business API pricing for travel agencies** in plain terms: what Meta changed, how to count the messages your agency actually sends, two deadlines to check before 1 January 2027, and practical ways to keep the cost down without replying less.

> This post is based on Meta's own pricing documentation for the WhatsApp Business Platform as of December 2026. Rates differ by country and change from time to time, so always check the current rate card in your WhatsApp Manager or with your provider.

## What changed on 1 October 2026

Meta charges for WhatsApp Business Platform messages per **delivered** message, not per message sent. What changed in October is which messages count.

| Message type | Before 1 October 2026 | From 1 October 2026 |
|---|---|---|
| **Service** (your free-form replies inside the 24-hour window) | Free | Charged per delivered message after **1,000 free per business phone number each month** |
| **Utility templates** sent inside an open 24-hour window | Free | Charged per delivered message |
| **Utility templates** outside the window | Charged | Charged (no change) |
| **Marketing templates** | Charged | Charged (no change) |
| **Authentication templates** (OTPs) | Charged | Charged (no change) |
| Messages inside a **free entry point window** (client came from a click-to-WhatsApp ad) | Free | Free (no change) |

A few details that matter for agencies:

- **Service messages are priced at the same rate as utility messages** in each market, per Meta's documentation. There are no volume discounts for service messages.
- **The 1,000 free service messages are per phone number, per month.** Unused messages do not carry over to the next month.
- **The free entry point window is unchanged.** When a client messages you from a click-to-WhatsApp ad and you reply, Meta's documentation says the window can stay open for up to 7 days, and messages inside it are not charged.

If you use the WhatsApp Business **app** on a phone, rather than the API, none of this applies to you. These charges are for the Business Platform, which is what lets several agents reply from one shared inbox.

## What this means for a travel agency

Travel sales are conversation-heavy. A single package booking is rarely one quote and one "confirmed". Think about what a typical inquiry involves:

- **First reply and questions:** dates, number of travellers, budget, hotel preference.
- **The quote:** the day-wise plan, then answers to follow-up questions about rooms, meals or transfers.
- **Revisions:** a different hotel, one night less, a pool.
- **Follow-ups:** checking in after the client has gone quiet.
- **After the booking:** advance received, hotel confirmed, vouchers, driver details, balance reminder, a "have a good trip" message.

Most of those are **service messages**, because the client wrote to you first and you are replying within 24 hours. Before October they cost nothing. Now, once your number passes 1,000 delivered service messages in a month, each one is billed.

For a solo agent with modest volume, the free allowance may cover the whole month. For a team answering inquiries all day from one number, it may not, and the bill becomes a real line in the monthly costs.

## A worked example: counting one month's messages

You don't need exact rates to plan. Start by counting.

Imagine an agency with three agents on one business number, in a busy month:

| | Count |
|---|---|
| New inquiries in the month | 150 |
| Average service replies per inquiry (questions, quote, revisions, follow-ups) | 12 |
| Service replies for inquiries | 1,800 |
| Confirmed bookings | 30 |
| Average service replies per booking after confirmation | 10 |
| Service replies for bookings | 300 |
| **Total service messages** | **2,100** |
| Free allowance for one number | 1,000 |
| **Billable service messages** | **1,100** |

Multiply the billable count by the service rate on your rate card, then add any utility, marketing or authentication templates you send. That is your WhatsApp cost for the month, before any provider fee.

Two things usually surprise agencies when they do this exercise. First, inquiries that never book generate most of the messages. Second, inquiries from click-to-WhatsApp ads may cost nothing for days, because they sit inside a free entry point window.

## Six ways to keep WhatsApp costs under control

None of these mean replying less to clients. The goal is fewer, more useful messages.

### Send one complete message instead of five short ones

"Hi", "checking", "here's the hotel", "and the price", "let me know" is five billable messages. One clear message with the plan, the price and a question is one. Good for the client too.

### Share the itinerary as a link, not as a stream of messages

A day-wise plan sent as a single link or PDF replaces a long series of messages describing each day. When the client asks for a change, update the plan and resend the link. Our guide on [how to make a travel quotation](/blog/how-to-make-a-travel-quotation) covers what that one message should contain.

### Use click-to-WhatsApp ads for new inquiries

If you already run Facebook or Instagram ads, ads that open a WhatsApp chat start a free entry point window. Replies to those clients in that window are not charged, which suits the early, message-heavy stage of an inquiry.

### Follow up on a schedule, not by habit

Three well-timed follow-ups beat ten nervous ones. Set a date for the next check-in and message once, with something useful. See [how to automate travel agency follow-ups](/blog/automate-travel-agency-follow-ups) for a simple routine.

### Be careful with templates inside the window

Utility templates sent inside an open window are now charged too. If a normal reply does the job, you don't gain anything by sending a template instead. Keep templates for messages that need one, such as reaching a client after 24 hours of silence.

### Check your numbers once a month

WhatsApp Manager shows delivered messages by type. Look at it monthly for the first quarter, compare it with your inquiry and booking counts, and you'll know your real cost per booking.

## Two deadlines to check before 1 January 2027

Meta's pricing documentation lists two account changes that can stop your messages if they are missed. Check both now, or ask your provider to confirm.

**A payment method on file.** If your WhatsApp Business account has no payment method, Meta delivers service messages within the free tier and stops delivering them after the free allowance is used. For a busy agency, that could mean replies to clients silently failing in the middle of the month.

**INR billing for India-billed accounts.** Meta introduced rupee billing for businesses whose billing country is India from 1 January 2026. Its documentation says these accounts must move to INR by 31 December 2026, and that from 1 January 2027 Meta will no longer deliver messages for non-INR accounts of those businesses. Currency is set when an account is created and cannot be changed later, so moving may involve setting up billing again. If you connected the Cloud API yourself or through a provider, confirm which applies to you this week.

## Is WhatsApp still worth it for travel sales?

Yes. Even with service messages charged, one confirmed booking usually covers a month of messages many times over. Take a Goa package where your margin is ₹6,000. If WhatsApp costs for the month come to a few hundred rupees, a single extra booking from faster, better replies pays for it.

The real risk isn't the per-message cost. It's chats scattered across personal phones, inquiries without an owner and follow-ups that never happen. Our guide on [why travel agents lose bookings in WhatsApp chats](/blog/whatsapp-marketing-for-travel-agents) covers how to fix that, and the [WhatsApp Business API setup guide](/blog/whatsapp-business-api-travel-agency-setup-guide) walks through connecting your number.

## How EzzySync fits in

EzzySync connects your own number through the official Meta WhatsApp Cloud API, and on the Agency Growth plan your team replies from one shared inbox with every chat linked to its lead. Meta's charges apply to your number as described above; EzzySync adds no per-message markup on top.

The rest of the product helps you send fewer, better messages: itinerary links and quote PDFs shared to the client's WhatsApp in one message, and a daily follow-up list so agents check in when it matters rather than all the time. See the [WhatsApp CRM](/features/whatsapp-automation) page for how the inbox works, or compare plans on [pricing](/pricing).

## Frequently asked questions

### Are WhatsApp replies to customers free on the Business API?

Not any more beyond the allowance. Since 1 October 2026, Meta charges per delivered service message after 1,000 free service messages per business phone number each month. Replies inside a free entry point window from a click-to-WhatsApp ad are still not charged.

### Does this apply to the WhatsApp Business app on my phone?

No. These charges are for the WhatsApp Business Platform (Cloud API), which software and shared inboxes use. The free WhatsApp Business app on a phone is not billed per message.

### How much will WhatsApp cost my travel agency each month?

Count your delivered service messages, subtract the 1,000 free ones, and multiply the rest by the service rate on Meta's rate card for your account. Add any template messages you send. Most of the volume comes from inquiry conversations, so fewer, fuller messages make the biggest difference.

### What happens if I don't move my account to INR billing?

According to Meta's documentation, India-billed accounts that have not moved to INR by 31 December 2026 will have their messages stop delivering from 1 January 2027. Check your account's currency in WhatsApp Manager or ask your provider.

### Do I need a payment method if I stay under 1,000 messages?

Service messages within the free allowance are delivered without one, but anything beyond it is not. Adding a payment method avoids replies failing in a busy month.
