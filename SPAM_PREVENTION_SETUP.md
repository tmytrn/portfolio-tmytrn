# Contact Form Spam Prevention Setup

This document describes the spam prevention measures implemented for the contact form on tmytrn.com.

## Overview

The contact form now includes multiple layers of spam protection:

1. **Cloudflare Turnstile** - CAPTCHA verification (managed/invisible mode)
2. **Enhanced Honeypot** - Hidden field that bots fill out
3. **Time Trap** - Rejects submissions sent too quickly
4. **Rate Limiting** - Per-IP submission limits
5. **Content Filter** - Detects common spam patterns

## Setup Steps

### 1. Create Cloudflare Turnstile Widget

1. Go to the [Cloudflare Dashboard](https://dash.cloudflare.com/)
2. Navigate to **Turnstile** in the sidebar
3. Click **Add Site**
4. Configure the widget:
   - **Site name**: tmytrn.com Contact Form
   - **Domain**: Add ALL domains where the form will be used:
     - `tmytrn.com`
     - `www.tmytrn.com`
     - `*.vercel.app` (for Vercel preview deployments)
     - `localhost` (for local development)
   - **Widget Mode**: Managed (recommended)
   - Click **Create**
5. Copy the **Site Key** and **Secret Key**

**Important**: If you don't add preview domains (like `*.vercel.app`), Turnstile will fail on preview deployments. You can add more domains later by editing the widget settings in Cloudflare.

### 2. Add Environment Variables in Vercel

Add the following environment variables to your Vercel project:

#### Production, Preview, and Development:
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` - Your Turnstile site key (public)
- `TURNSTILE_SECRET_KEY` - Your Turnstile secret key (keep private)

**How to add in Vercel:**
1. Go to your project in Vercel Dashboard
2. Navigate to **Settings** → **Environment Variables**
3. Add both variables and select which environments they apply to
4. Redeploy your application

#### Local Development:
Create a `.env.local` file in the project root:

```bash
NEXT_PUBLIC_TURNSTILE_SITE_KEY=your_site_key_here
TURNSTILE_SECRET_KEY=your_secret_key_here
RESEND_API_KEY=your_resend_key_here
```

**Note**: If `TURNSTILE_SECRET_KEY` is not configured in development, the API will log a warning and skip Turnstile verification. In production, missing Turnstile configuration will cause verification to fail.

## Implemented Protection Layers

### 1. Cloudflare Turnstile
- **Frontend**: Visible widget with clear loading and verification states
- **Backend**: Server-side verification before sending email
- **Behavior**: Real users see clear status and can retry if verification fails
- **Fallback**: If verification fails to load, shows mailto link to contact directly
- **Graceful degradation**: Missing configuration in development skips verification with warning

### 2. Enhanced Honeypot
- **Frontend**: Hidden field (`honeypot`) positioned off-screen and hidden from screen readers
- **Backend**: Returns fake success (200 OK) if filled out, so bots don't adapt
- **Previous behavior**: Returned 400 error (now fixed)

### 3. Time Trap
- **Tracks**: Form render timestamp sent with submission
- **Threshold**: Silently drops submissions sent within 3 seconds of rendering
- **Behavior**: Returns fake success (200 OK) to avoid bot detection

### 4. Per-IP Rate Limiting
- **Limit**: 3 submissions per IP address per hour
- **Storage**: In-memory Map (automatically cleaned up)
- **Behavior**: Silently drops excessive submissions with fake success
- **Note**: In-memory rate limiting resets on serverless function cold starts

### 5. Content Filter
- **Spam Keywords**: Detects common spam terms (viagra, casino, crypto, etc.)
- **URL Count**: Flags messages with more than 2 URLs
- **Scope**: Checks message, company, and title fields
- **Behavior**: Returns fake success (200 OK) for suspicious content

## Vercel Firewall Rate Limiting (Recommended)

For production-grade rate limiting that persists across serverless instances, configure a Vercel Firewall rule:

1. Go to your Vercel project dashboard
2. Navigate to **Settings** → **Firewall**
3. Create a new rule:
   - **Name**: Contact Form Rate Limit
   - **Path**: `/api/contact`
   - **Action**: Rate Limit
   - **Rate**: 3 requests per hour per IP
   - **Response**: 429 Too Many Requests

**Benefit**: This provides persistent rate limiting across all serverless function instances.

## User Experience

### Real Users
- See clear, helpful error messages for validation failures
- Complete visible Turnstile verification (usually automatic, one click)
- See verification status: "Loading...", "✓ Verified", or error states
- Can retry if verification fails
- If Turnstile fails to load, see clear fallback with direct email link to tommy@tmytrn.com
- Never get stuck - always have a path forward
- Receive confirmation when submission succeeds

### Bots/Spammers
- Receive fake success responses for all spam prevention triggers
- Cannot determine which protection layer caught them
- Waste resources submitting spam that never reaches the inbox

## Testing

After deployment, test the following scenarios:

1. **Valid submission**: Should work normally
2. **Missing fields**: Should show validation error
3. **Turnstile challenge**: May appear for suspicious patterns
4. **Quick submission**: Will be silently dropped (open form, submit immediately)
5. **Rate limiting**: Try 4 submissions in quick succession

## Monitoring

The API route logs spam prevention triggers:

```javascript
console.log(`Honeypot triggered from IP: ${clientIp}`);
console.log(`Time trap triggered from IP: ${clientIp}`);
console.log(`Rate limit exceeded for IP: ${clientIp}`);
console.log(`Spam content detected from IP: ${clientIp}`);
console.log(`Turnstile verification failed from IP: ${clientIp}`);
```

Monitor these logs in Vercel's **Logs** tab to track spam attempts.

## Files Changed

- `components/v2/ContactSection.js` - Added Turnstile widget and form render tracking
- `pages/api/contact.js` - Added all spam prevention measures
- `SPAM_PREVENTION_SETUP.md` - This documentation

## Troubleshooting

### "Please complete the security verification below" but no widget appears

**Possible causes:**
1. **Domain not configured in Cloudflare**: Add the current domain to your Turnstile widget settings
   - For Vercel previews, add `*.vercel.app`
   - For production, add `tmytrn.com` and `www.tmytrn.com`
2. **Environment variable not set**: Verify `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set in Vercel
3. **Script blocked**: Check browser console for blocked requests or CSP issues

**User fallback**: If the widget fails to load, users will see a retry button and a mailto link to contact you directly at tommy@tmytrn.com. The form will not accept submissions without valid verification, ensuring bots cannot bypass protection.

### Widget shows but verification fails

**Check:**
1. Verify `TURNSTILE_SECRET_KEY` is set correctly in Vercel
2. Check server logs for Turnstile API errors
3. Ensure the secret key matches the site key

### Local development

If `TURNSTILE_SECRET_KEY` is not set locally, the server will log a warning and skip verification. This allows local development without configuring Turnstile.

## Security Notes

- All spam prevention measures return fake success (200 OK) except Turnstile failures
- Turnstile failures show user-friendly error messages with retry option and email fallback
- Users are never stuck - if verification fails, they can contact you directly via the displayed email link
- Server always requires valid Turnstile verification - no bypass allowed
- Never expose which specific check failed to avoid helping spammers
- Rate limiting is in-memory and resets on cold starts (use Vercel Firewall for production)
- All environment variables are properly scoped (public vs. secret)
