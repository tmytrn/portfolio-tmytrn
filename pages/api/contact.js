const rateLimitStore = new Map();

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 3;
const MIN_FORM_TIME_MS = 3000;

const SPAM_KEYWORDS = [
  'viagra',
  'cialis',
  'casino',
  'lottery',
  'weight loss',
  'click here',
  'buy now',
  'limited offer',
  'act now',
  'crypto',
  'bitcoin',
  'investment opportunity',
];

function cleanupRateLimitStore() {
  const now = Date.now();
  for (const [ip, data] of rateLimitStore.entries()) {
    if (now - data.windowStart > RATE_LIMIT_WINDOW_MS) {
      rateLimitStore.delete(ip);
    }
  }
}

function checkRateLimit(ip) {
  cleanupRateLimitStore();
  
  const now = Date.now();
  const record = rateLimitStore.get(ip);

  if (!record) {
    rateLimitStore.set(ip, { count: 1, windowStart: now });
    return true;
  }

  if (now - record.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitStore.set(ip, { count: 1, windowStart: now });
    return true;
  }

  if (record.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return false;
  }

  record.count++;
  return true;
}

function containsSpam(text) {
  if (!text) return false;
  
  const lowerText = text.toLowerCase();
  
  if (SPAM_KEYWORDS.some(keyword => lowerText.includes(keyword))) {
    return true;
  }

  const urlMatches = text.match(/https?:\/\//gi);
  if (urlMatches && urlMatches.length > 2) {
    return true;
  }

  return false;
}

async function verifyTurnstile(token, ip) {
  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  
  if (!secretKey) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('TURNSTILE_SECRET_KEY not configured - skipping verification in development');
      return { success: true };
    }
    console.error('TURNSTILE_SECRET_KEY not configured in production');
    return { success: false, error: 'Configuration error' };
  }

  if (!token) {
    return { success: false, error: 'No token provided' };
  }

  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        secret: secretKey,
        response: token,
        remoteip: ip,
      }),
    });

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Turnstile verification error:', error);
    return { success: false, error: 'Verification failed' };
  }
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = forwarded ? forwarded.split(',')[0].trim() : req.socket.remoteAddress;
  return ip || 'unknown';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const RESEND_API_KEY = process.env.RESEND_API_KEY;
  const INBOX = 'tommy@tmytrn.com';
  const configuredFrom = process.env.CONTACT_FROM_EMAIL;
  const CONTACT_FROM_EMAIL =
    configuredFrom && !configuredFrom.includes('resend.dev')
      ? configuredFrom
      : 'Tommy Tran <contact@sender-bot.tmytrn.com>';

  if (!RESEND_API_KEY) {
    console.error('RESEND_API_KEY is not configured');
    return res.status(500).json({ 
      error: 'Email service is not configured. Please contact me directly at tommy@tmytrn.com' 
    });
  }

  const clientIp = getClientIp(req);

  const {
    firstName,
    lastName,
    company,
    title,
    email,
    budgetMin,
    budgetMax,
    details,
    honeypot,
    turnstileToken,
    formRenderTime,
  } = req.body;

  if (honeypot) {
    console.log(`Honeypot triggered from IP: ${clientIp}`);
    return res.status(200).json({ 
      success: true, 
      message: 'Email sent successfully',
    });
  }

  if (formRenderTime) {
    const submissionTime = Date.now();
    const timeSinceRender = submissionTime - formRenderTime;
    if (timeSinceRender < MIN_FORM_TIME_MS) {
      console.log(`Time trap triggered from IP: ${clientIp} (${timeSinceRender}ms)`);
      return res.status(200).json({ 
        success: true, 
        message: 'Email sent successfully',
      });
    }
  }

  if (!checkRateLimit(clientIp)) {
    console.log(`Rate limit exceeded for IP: ${clientIp}`);
    return res.status(200).json({ 
      success: true, 
      message: 'Email sent successfully',
    });
  }

  if (containsSpam(details) || containsSpam(company) || containsSpam(title)) {
    console.log(`Spam content detected from IP: ${clientIp}`);
    return res.status(200).json({ 
      success: true, 
      message: 'Email sent successfully',
    });
  }

  if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
    const turnstileResult = await verifyTurnstile(turnstileToken, clientIp);
    if (!turnstileResult.success) {
      console.log(`Turnstile verification failed from IP: ${clientIp}`, turnstileResult);
      return res.status(400).json({ 
        error: 'Security verification failed. Please try again or contact me directly at tommy@tmytrn.com' 
      });
    }
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid email is required' });
  }

  if (!firstName || !lastName) {
    return res.status(400).json({ error: 'First name and last name are required' });
  }

  if (firstName?.length > 100 || lastName?.length > 100) {
    return res.status(400).json({ error: 'Name fields are too long' });
  }

  if (company?.length > 200 || title?.length > 200) {
    return res.status(400).json({ error: 'Company or title field is too long' });
  }

  if (email?.length > 200) {
    return res.status(400).json({ error: 'Email is too long' });
  }

  if (details?.length > 5000) {
    return res.status(400).json({ error: 'Details field is too long' });
  }

  const formatBudget = (value) => {
    if (value >= 50000) return '$50k+';
    return `$${value / 1000}k`;
  };

  const escapeHtml = (value) =>
    String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const budgetRange = `${formatBudget(budgetMin)} - ${formatBudget(budgetMax)}`;
  const subject = `New Contact from ${firstName} ${lastName} (${budgetRange})`;
  const replyName = `${firstName} ${lastName}`.replace(/[<>"\r\n]/g, '').trim();
  const replyTo = replyName ? `${replyName} <${email}>` : email;

  const textBody = `
New contact form submission from tmytrn.com

Name: ${firstName} ${lastName}
Email: ${email}
${company ? `Company: ${company}` : ''}
${title ? `Title: ${title}` : ''}
Budget Range: ${budgetRange}

${details ? `Message:\n${details}` : 'No additional details provided.'}
`.trim();

  const htmlBody = `
<html>
  <body style="font-family: 'EB Garamond', Georgia, serif; color: #152057; line-height: 1.6;">
    <h2 style="margin-bottom: 20px;">New contact form submission from tmytrn.com</h2>
    
    <table style="margin-bottom: 20px;">
      <tr>
        <td style="padding: 8px 12px 8px 0; font-weight: bold;">Name:</td>
        <td style="padding: 8px 0;">${escapeHtml(firstName)} ${escapeHtml(lastName)}</td>
      </tr>
      <tr>
        <td style="padding: 8px 12px 8px 0; font-weight: bold;">Email:</td>
        <td style="padding: 8px 0;"><a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></td>
      </tr>
      ${company ? `
      <tr>
        <td style="padding: 8px 12px 8px 0; font-weight: bold;">Company:</td>
        <td style="padding: 8px 0;">${escapeHtml(company)}</td>
      </tr>
      ` : ''}
      ${title ? `
      <tr>
        <td style="padding: 8px 12px 8px 0; font-weight: bold;">Title:</td>
        <td style="padding: 8px 0;">${escapeHtml(title)}</td>
      </tr>
      ` : ''}
      <tr>
        <td style="padding: 8px 12px 8px 0; font-weight: bold;">Budget Range:</td>
        <td style="padding: 8px 0;">${budgetRange}</td>
      </tr>
    </table>
    
    ${details ? `
    <div style="margin-top: 20px;">
      <p style="font-weight: bold; margin-bottom: 8px;">Message:</p>
      <p style="white-space: pre-wrap;">${escapeHtml(details)}</p>
    </div>
    ` : '<p style="color: #666;">No additional details provided.</p>'}
  </body>
</html>
`.trim();

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: CONTACT_FROM_EMAIL,
        to: [INBOX],
        reply_to: replyTo,
        subject: subject,
        text: textBody,
        html: htmlBody,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('Resend API error:', data);
      return res.status(500).json({ 
        error: 'Failed to send email. Please try again or contact me directly at tommy@tmytrn.com' 
      });
    }

    return res.status(200).json({ 
      success: true, 
      message: 'Email sent successfully',
      id: data.id,
    });
  } catch (error) {
    console.error('Error sending email:', error);
    return res.status(500).json({ 
      error: 'Failed to send email. Please try again or contact me directly at tommy@tmytrn.com' 
    });
  }
}
